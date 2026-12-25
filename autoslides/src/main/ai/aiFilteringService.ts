import { ACCOUNT_BLOCKED_TEXT } from '@common/accountBlocked';
import { API_PATHS } from '@common/serviceUrls';
import type { ClassificationPrompts } from '@common/types';
import { ConfigService, MODELSCOPE_API_BASE_URL } from '@main/platform/configService';
import { ApiCredentialError, type ApiCredentialErrorCode, type ApiCredentialService } from '@main/platform/apiCredential';
import { apiBaseHeaders, apiOrigin } from '@main/platform/apiHost';
import { AIPromptsService } from './aiPromptsService';
import { CopilotService } from './copilotService';
import {
  LLMApiService,
  LLMProviderId,
  LLMError,
  ChatMessage,
  ContentPart,
  ChatCompletionResponse,
  LLMResult,
  type BuiltinModelState
} from './llmApiService';
import { createLogger } from '@main/infra/logger';

const log = createLogger('AIFiltering');

export type ClassificationValue = 'slide' | 'not_slide' | 'may_be_slide_edit';

export interface ClassificationResult {
  classification: ClassificationValue;
}

export interface BatchClassificationResult {
  [key: string]: ClassificationValue;
}

export interface AIFilteringResult {
  success: boolean;
  result?: ClassificationResult | BatchClassificationResult;
  // Human-readable error string. Kept for back-compat with existing renderer
  // parseAIError() regex-matching. New code should prefer `errorKind`.
  error?: string;
  // Typed error kind for future switch-based error surfacing.
  // TODO(notification-system): downstream (usePostProcessing, postProcessingService)
  // currently treats error results by leaving images classified as 'slide'. Route
  // `errorKind` through a session notification channel + surface in Results View
  // when we add the proper error-display system.
  /** The transport's kind, or `sign_in_required` when the built-in AI has no sign-in to use (none, or Yanhekt refused it), `account_blocked` when AutoSlides blocked the account. */
  errorKind?: LLMError['kind'] | 'sign_in_required' | 'account_blocked';
  modelUsed?: string;
}

// Built-in service configuration
const BUILTIN_FALLBACK_MODEL = 'agnes-2.0-flash';

/** No credential for the built-in AI: signed out or refused, blocked, or the API could not issue one. */
class BuiltinCredentialError extends Error {
  constructor(message: string, readonly kind: 'sign_in_required' | 'cloudflare_blocked' | 'account_blocked' | 'network') {
    super(message);
  }
}

const BUILTIN_CREDENTIAL_ERRORS: Record<ApiCredentialErrorCode, { kind: BuiltinCredentialError['kind']; message: string }> = {
  'signed-out': { kind: 'sign_in_required', message: 'Not signed in' },
  rejected: { kind: 'sign_in_required', message: 'Yanhekt did not accept this sign-in; sign in again' },
  blocked: { kind: 'cloudflare_blocked', message: 'The built-in AI was blocked, often by a proxy or VPN' },
  'account-blocked': { kind: 'account_blocked', message: ACCOUNT_BLOCKED_TEXT },
  unavailable: { kind: 'network', message: 'The built-in AI could not be reached' },
};

export class AIFilteringService {
  private configService: ConfigService;
  private aiPromptsService: AIPromptsService;
  private copilotService: CopilotService;
  private llm: LLMApiService;
  private credentials: Pick<ApiCredentialService, 'requireCredential' | 'refresh'>;
  // Fetched once and held for the life of the process (see resolveBuiltinModel), not
  // re-fetched on a timer. The Settings "refresh" button and an `ai_paused` answer are
  // the ways to pick up a server-side change without an app restart.
  private builtinModelCache: BuiltinModelState | null = null;

  constructor(
    configService: ConfigService,
    aiPromptsService: AIPromptsService,
    llmApiService: LLMApiService,
    credentials: Pick<ApiCredentialService, 'requireCredential' | 'refresh'>
  ) {
    this.configService = configService;
    this.aiPromptsService = aiPromptsService;
    this.copilotService = new CopilotService();
    this.llm = llmApiService;
    this.credentials = credentials;
  }

  updateRateLimitConfig(): void {
    this.llm.updateRateLimitConfig();
  }

  getRateLimit(): number {
    return this.llm.getRateLimit();
  }

  /**
   * Resolve provider/URL/key/model-chain for the current service type.
   */
  private resolveRequestContext(): {
    providerId: LLMProviderId;
    baseUrl: string;
    models: string[];      // Model chain (primary first). Single-element for non-ModelScope.
    serviceType: 'builtin' | 'copilot' | 'custom';
  } {
    const config = this.configService.getAIFilteringConfig();

    if (config.serviceType === 'builtin') {
      return {
        providerId: 'builtin',
        baseUrl: `${apiOrigin()}${API_PATHS.builtinAi}`,
        // Placeholder — the live model name is resolved per-call in resolveBuiltinModel()
        // (classifySingleImage/classifyMultipleImages), since it requires an async fetch.
        models: [BUILTIN_FALLBACK_MODEL],
        serviceType: 'builtin'
      };
    }

    if (config.serviceType === 'copilot') {
      return {
        providerId: 'copilot',
        baseUrl: 'https://api.githubcopilot.com',
        models: [config.copilotModelName || 'gpt-4.1'],
        serviceType: 'copilot'
      };
    }

    // Custom service
    const providerId: LLMProviderId = config.customProviderId;
    let models: string[];
    if (providerId === 'modelscope') {
      models = config.customModelChain.length > 0
        ? [...config.customModelChain]
        : (config.customModelName ? [config.customModelName] : []);
    } else {
      models = config.customModelName ? [config.customModelName] : [];
    }
    return { providerId, baseUrl: config.customApiBaseUrl, models, serviceType: 'custom' };
  }

  /**
   * Build the auth-resolved request headers, handling Copilot token exchange and
   * built-in User-Agent requirements.
   */
  private async buildRequestHeaders(
    providerId: LLMProviderId,
    baseUrl: string,
    token: string | undefined,
    hasImages: boolean
  ): Promise<{ headers: Record<string, string>; apiKey: string }> {
    const config = this.configService.getAIFilteringConfig();

    if (providerId === 'copilot') {
      const ghoToken = config.copilotGhoToken;
      if (!ghoToken) throw new Error('Copilot gho_ token not configured');
      const apiKey = await this.copilotService.getApiToken(ghoToken);
      return { headers: this.copilotService.buildCopilotHeaders(apiKey, hasImages), apiKey };
    }

    if (providerId === 'builtin') {
      // The app's credential for this token, never the token itself.
      let credential: string;
      try {
        credential = await this.credentials.requireCredential(token);
      } catch (error) {
        if (!(error instanceof ApiCredentialError)) throw error;
        const { kind, message } = BUILTIN_CREDENTIAL_ERRORS[error.code];
        throw new BuiltinCredentialError(message, kind);
      }
      return {
        headers: {
          ...apiBaseHeaders(),
          'Authorization': `Bearer ${credential}`,
          'Content-Type': 'application/json'
        },
        apiKey: credential
      };
    }

    // Custom (modelscope / other)
    const apiKey = config.customApiKey;
    return {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      apiKey
    };
  }

  /**
   * GET /v1/model for the built-in service: display name, request settings and
   * whether it is paused. Needs no sign-in.
   */
  async getBuiltinModelInfo(): Promise<BuiltinModelState> {
    const info = await this.llm.getBuiltinModelInfo();
    this.builtinModelCache = info;
    return info;
  }

  /**
   * The model name sent on builtin classification requests. Fetched once and held for
   * the life of the process (not re-fetched on a timer); falls back to
   * BUILTIN_FALLBACK_MODEL (without caching the failure) on a fetch error so a transient
   * outage doesn't stick: the next call retries the real fetch.
   */
  private async resolveBuiltinModel(): Promise<string> {
    if (this.builtinModelCache) return this.builtinModelCache.model;
    try {
      return (await this.getBuiltinModelInfo()).model;
    } catch (error) {
      log.error('resolveBuiltinModel: falling back to default model', error);
      return BUILTIN_FALLBACK_MODEL;
    }
  }

  /**
   * Run one completion for a classify call: headers, model chain, and for the
   * built-in AI one new credential and one retry on 401 `credential-required`
   * or 403 `blocked` (the account was blocked after the credential was issued).
   * A reply that `isUsable` refuses is asked for once more, with every service.
   * An `ai_paused` answer drops the cached model info, so the next look sees
   * the pause.
   */
  private async runCompletion(
    ctx: ReturnType<AIFilteringService['resolveRequestContext']>,
    token: string | undefined,
    messages: ChatMessage[],
    modelOverride: string | undefined,
    isUsable: (content: string) => boolean
  ): Promise<LLMResult<ChatCompletionResponse> | AIFilteringResult> {
    let auth: { headers: Record<string, string>; apiKey: string };
    try {
      auth = await this.buildRequestHeaders(ctx.providerId, ctx.baseUrl, token, true);
    } catch (error) {
      if (error instanceof BuiltinCredentialError) {
        return { success: false, error: error.message, errorKind: error.kind };
      }
      throw error;
    }

    // modelOverride forces a specific model and bypasses the chain; builtin resolves the
    // live server-reported model (cached); otherwise use the resolved chain (single-element
    // for non-ModelScope providers, so no chain logic runs).
    const models = modelOverride
      ? [modelOverride]
      : ctx.serviceType === 'builtin'
        ? [await this.resolveBuiltinModel()]
        : ctx.models;
    if (models.length === 0) {
      return { success: false, error: 'No model configured', errorKind: 'unknown' };
    }

    const run = (headers: Record<string, string>, apiKey: string) =>
      this.llm.runWithModelChain(ctx.providerId, { baseUrl: ctx.baseUrl, apiKey, messages, headers, isUsable }, models);

    let result = await run(auth.headers, auth.apiKey);
    if (
      ctx.providerId === 'builtin' && token && !result.ok && (
        (result.error.status === 401 && result.error.code === 'credential-required') ||
        (result.error.status === 403 && result.error.code === 'blocked')
      )
    ) {
      const accountBlocked = result.error.status === 403;
      log.info('Built-in AI refused the credential; asking for a new one');
      const credential = await this.credentials.refresh(token);
      if (credential) {
        result = await run({ ...auth.headers, Authorization: `Bearer ${credential}` }, credential);
      } else if (accountBlocked) {
        const { kind, message } = BUILTIN_CREDENTIAL_ERRORS['account-blocked'];
        return { success: false, error: message, errorKind: kind };
      }
    }
    if (!result.ok && result.error.kind === 'ai_paused') {
      this.builtinModelCache = null;
    }
    return result;
  }

  private parseClassificationResult(content: string, allowEdit: boolean): ClassificationResult | null {
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const raw = parsed.classification;
        if (raw === 'slide' || raw === 'not_slide') return { classification: raw };
        if (raw === 'may_be_slide_edit') {
          return { classification: allowEdit ? 'may_be_slide_edit' : 'not_slide' };
        }
      }
    } catch (error) {
      log.error('Failed to parse classification result:', error);
    }
    return null;
  }

  private parseBatchClassificationResult(content: string, allowEdit: boolean): BatchClassificationResult | null {
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const result: BatchClassificationResult = {};
        for (const [key, value] of Object.entries(parsed)) {
          if (value === 'slide' || value === 'not_slide') {
            result[key] = value as ClassificationValue;
          } else if (value === 'may_be_slide_edit') {
            result[key] = allowEdit ? 'may_be_slide_edit' : 'not_slide';
          }
        }
        if (Object.keys(result).length > 0) return result;
      }
    } catch (error) {
      log.error('Failed to parse batch classification result:', error);
    }
    return null;
  }

  /**
   * Convert an LLMError to the legacy `{ success: false, error: string }` shape that
   * downstream renderer code parses. Keeps back-compat with the existing parseAIError()
   * regex matching while also exposing the typed `errorKind`.
   */
  private toFailureResult(error: LLMError): AIFilteringResult {
    const detail = error.kind === 'parse_failed'
      ? error.message
      : (error.rawProviderMessage || error.message);
    const message = error.status
      ? `HTTP ${error.status}: ${detail}`
      : error.message;
    return { success: false, error: message, errorKind: error.kind, modelUsed: error.modelAttempted };
  }

  /**
   * The prompts a run that starts now sends with all its requests. 'live' and
   * 'recorded' are legacy storage keys in the prompts file: 'live' is the
   * single-output prompt shape ({ classification }), 'recorded' the batch shape
   * ({ image_N }).
   */
  getClassificationPrompts(distinguish = this.configService.getDistinguishMaybeSlide()): ClassificationPrompts {
    const variant = distinguish ? 'distinguish' : 'simple';
    return {
      distinguish,
      single: this.aiPromptsService.getPrompt('live', variant),
      batch: this.aiPromptsService.getPrompt('recorded', variant),
    };
  }

  /** `prompts`: those of the run this request belongs to; the saved ones without. */
  async classifySingleImage(
    base64Image: string,
    token?: string,
    modelOverride?: string,
    prompts?: ClassificationPrompts
  ): Promise<AIFilteringResult> {
    log.debug('classifySingleImage called', { hasToken: !!token, modelOverride });

    try {
      const ctx = this.resolveRequestContext();
      // Each endpoint is hardwired to the prompt shape its parser expects.
      const { distinguish, single: prompt } = prompts ?? this.getClassificationPrompts();

      const imageUrl = base64Image.startsWith('data:')
        ? base64Image
        : `data:image/png;base64,${base64Image}`;

      const messages: ChatMessage[] = [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageUrl, detail: 'low' } }
          ]
        }
      ];

      const result = await this.runCompletion(ctx, token, messages, modelOverride,
        (content) => this.parseClassificationResult(content, distinguish) !== null);
      if (!('ok' in result)) return result;

      if (!result.ok) {
        log.error('classifySingleImage LLM error', result.error);
        return this.toFailureResult(result.error);
      }

      const firstChoice = result.value.choices?.[0];
      const responseContent = firstChoice?.message?.content || '';
      const parsed = this.parseClassificationResult(responseContent, distinguish);
      if (parsed) {
        return { success: true, result: parsed, modelUsed: result.modelUsed };
      }
      if (!responseContent) {
        log.error('classifySingleImage empty assistant content', {
          finishReason: firstChoice?.finish_reason,
          hasReasoningContent: !!(firstChoice?.message && 'reasoning_content' in firstChoice.message
            && (firstChoice.message as { reasoning_content?: unknown }).reasoning_content)
        });
      }
      return {
        success: false,
        error: `Failed to parse AI response: ${responseContent}`,
        errorKind: 'parse_failed',
        modelUsed: result.modelUsed
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, error: errorMessage, errorKind: 'unknown' };
    }
  }

  async classifyMultipleImages(
    base64Images: string[],
    token?: string,
    modelOverride?: string,
    prompts?: ClassificationPrompts
  ): Promise<AIFilteringResult> {
    log.debug('classifyMultipleImages called', {
      imageCount: base64Images.length, hasToken: !!token, modelOverride
    });

    try {
      const ctx = this.resolveRequestContext();
      const { distinguish, batch: prompt } = prompts ?? this.getClassificationPrompts();

      const contentParts: ContentPart[] = [{ type: 'text', text: prompt }];
      for (const base64Image of base64Images) {
        const imageUrl = base64Image.startsWith('data:')
          ? base64Image
          : `data:image/png;base64,${base64Image}`;
        contentParts.push({ type: 'image_url', image_url: { url: imageUrl, detail: 'low' } });
      }
      const messages: ChatMessage[] = [{ role: 'user', content: contentParts }];

      const result = await this.runCompletion(ctx, token, messages, modelOverride,
        (content) => this.parseBatchClassificationResult(content, distinguish) !== null);
      if (!('ok' in result)) return result;

      if (!result.ok) {
        log.error('classifyMultipleImages LLM error', result.error);
        return this.toFailureResult(result.error);
      }

      const firstChoice = result.value.choices?.[0];
      const responseContent = firstChoice?.message?.content || '';
      const parsed = this.parseBatchClassificationResult(responseContent, distinguish);
      if (parsed) {
        return { success: true, result: parsed, modelUsed: result.modelUsed };
      }
      if (!responseContent) {
        log.error('classifyMultipleImages empty assistant content', {
          finishReason: firstChoice?.finish_reason,
          hasReasoningContent: !!(firstChoice?.message && 'reasoning_content' in firstChoice.message
            && (firstChoice.message as { reasoning_content?: unknown }).reasoning_content)
        });
      }
      return {
        success: false,
        error: `Failed to parse AI batch response: ${responseContent}`,
        errorKind: 'parse_failed',
        modelUsed: result.modelUsed
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, error: errorMessage, errorKind: 'unknown' };
    }
  }

  isConfigured(token?: string): boolean {
    const config = this.configService.getAIFilteringConfig();

    if (config.serviceType === 'builtin') {
      return !!token && token.length > 0;
    }
    if (config.serviceType === 'copilot') {
      return !!config.copilotGhoToken;
    }
    const hasModel =
      (config.customModelChain && config.customModelChain.length > 0) ||
      !!config.customModelName;
    return !!(config.customApiBaseUrl && config.customApiKey && hasModel);
  }

  getServiceType(): 'builtin' | 'custom' | 'copilot' {
    return this.configService.getAIFilteringConfig().serviceType;
  }

  getCopilotService(): CopilotService {
    return this.copilotService;
  }

  /**
   * List models that have been marked exhausted (quota_exceeded) in this app session
   * for the given provider. Returns [] for non-ModelScope providers in practice since
   * only ModelScope surfaces per-model daily quotas.
   */
  getExhaustedModels(): string[] {
    const config = this.configService.getAIFilteringConfig();
    if (config.serviceType !== 'custom') return [];
    return this.llm.getExhaustedModels(config.customProviderId, config.customApiBaseUrl);
  }
}

// Silence unused-import warning for MODELSCOPE_API_BASE_URL — re-exported for callers.
export { MODELSCOPE_API_BASE_URL };
