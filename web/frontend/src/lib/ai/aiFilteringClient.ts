// AI-filtering provider resolution + response parsing.
// Web analogue of autoslides/src/main/ai/aiFilteringService.ts, LLM-only:
// one image per request, or a batch in one request. Three service types:
//  - builtin: same-origin `/api/ai` (this host forwards to the AI origin),
//    keyed by the user's own login token (same gate as desktop: configured
//    iff signed in);
//  - copilot: GitHub Copilot through same-origin `/api/copilot/v1` (this host
//    forwards to the copilot-proxy Worker over a service binding), keyed by
//    the gho_/ghu_ token from the device flow;
//  - custom: any OpenAI-compatible endpoint (must allow browser CORS).

import { configStore, type AIServiceType } from '../../stores/configStore';
import { authStore } from '../../stores/authStore';
import type { ClassificationValue, ClassifierCallbacks, SingleClassificationResult, UnifiedClassificationResult } from '../postProcessing/types';
import { DISTINGUISH_BATCH_PROMPT, DISTINGUISH_LIVE_PROMPT } from './prompt';
import { chatCompletionWithImage, BUILTIN_API_BASE_URL, BUILTIN_MODEL } from './llmClient';
import { COPILOT_PROXY_BASE_URL } from './copilotAuth';
import { createLogger } from '../logger';

const log = createLogger('AIFiltering');

// Fixed: the copilot-proxy deployment allowlists this model (MODELS env).
export const COPILOT_MODEL = 'gpt-4.1';

/** Whether the selected service type has the credentials it needs. */
export function isAIFilteringConfigured(): boolean {
  switch (configStore.aiServiceType) {
    case 'builtin':
      return !!authStore.token.value;
    case 'copilot':
      return !!configStore.aiCopilotToken;
    case 'custom':
      return !!configStore.aiCustomBaseUrl && !!configStore.aiCustomApiKey && !!configStore.aiCustomModel;
    default:
      return false;
  }
}

/** Enabled in settings AND usable — the runner's phase-3 gate. */
export function isAIFilteringActive(): boolean {
  return configStore.aiFilteringEnabled && isAIFilteringConfigured();
}

const VALID_CLASSIFICATIONS: ClassificationValue[] = ['slide', 'not_slide', 'may_be_slide_edit'];

/**
 * Extract `{"classification": ...}` from the model output. Tolerates prose
 * around the JSON (regex grabs the first {...} block, desktop parity).
 */
export function parseClassificationResult(content: string): ClassificationValue | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { classification?: string };
    const value = parsed.classification as ClassificationValue | undefined;
    return value && VALID_CLASSIFICATIONS.includes(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Read `{"image_0": …, "image_1": …}`. Keys with an unknown value are left
 * out (phase 3 keeps a slide it has no verdict for); null when nothing usable.
 */
export function parseBatchClassificationResult(content: string): Record<string, ClassificationValue> | null {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    const result: Record<string, ClassificationValue> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (VALID_CLASSIFICATIONS.includes(value as ClassificationValue)) result[key] = value as ClassificationValue;
    }
    return Object.keys(result).length > 0 ? result : null;
  } catch {
    return null;
  }
}

interface RequestContext {
  baseUrl: string;
  apiKey: string;
  model: string;
  serviceType: AIServiceType;
}

function resolveRequestContext(token: string | undefined): RequestContext {
  switch (configStore.aiServiceType) {
    case 'builtin': {
      if (!token) throw new Error('Builtin AI service requires a signed-in user token');
      return { baseUrl: BUILTIN_API_BASE_URL, apiKey: token, model: BUILTIN_MODEL, serviceType: 'builtin' };
    }
    case 'copilot':
      return {
        baseUrl: `${COPILOT_PROXY_BASE_URL}/v1`,
        apiKey: configStore.aiCopilotToken,
        model: COPILOT_MODEL,
        serviceType: 'copilot',
      };
    case 'custom':
      return {
        baseUrl: configStore.aiCustomBaseUrl.replace(/\/+$/, ''),
        apiKey: configStore.aiCustomApiKey,
        model: configStore.aiCustomModel,
        serviceType: 'custom',
      };
    default:
      throw new Error(`Unknown AI service type: ${String(configStore.aiServiceType)}`);
  }
}

/**
 * Build the classifier injected into the post-processing pipeline. Provider
 * settings are re-read per call, so a settings change applies to the next
 * classification without restarting the pass.
 */
export function createClassifier(): ClassifierCallbacks {
  return {
    async classifySingleImage(base64Image, token): Promise<SingleClassificationResult> {
      let ctx: RequestContext;
      try {
        ctx = resolveRequestContext(token);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { success: false, error: message, errorKind: 'unknown' };
      }

      const result = await chatCompletionWithImage({
        baseUrl: ctx.baseUrl,
        apiKey: ctx.apiKey,
        model: ctx.model,
        prompt: DISTINGUISH_LIVE_PROMPT,
        base64Images: [base64Image],
        serviceType: ctx.serviceType,
      });
      if (!result.ok) {
        return { success: false, error: result.error.message, errorKind: result.error.kind };
      }

      const classification = parseClassificationResult(result.content);
      if (!classification) {
        log.warn('Failed to parse classification from response:', result.content.slice(0, 200));
        return {
          success: false,
          error: `Could not parse classification from response: ${result.content.slice(0, 120)}`,
          errorKind: 'parse_failed',
        };
      }
      return { success: true, result: { classification } };
    },

    async classifyMultipleImages(base64Images, token): Promise<UnifiedClassificationResult> {
      let ctx: RequestContext;
      try {
        ctx = resolveRequestContext(token);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { success: false, error: message, errorKind: 'unknown' };
      }

      const result = await chatCompletionWithImage({
        baseUrl: ctx.baseUrl,
        apiKey: ctx.apiKey,
        model: ctx.model,
        prompt: DISTINGUISH_BATCH_PROMPT,
        base64Images,
        serviceType: ctx.serviceType,
      });
      if (!result.ok) {
        return { success: false, error: result.error.message, errorKind: result.error.kind };
      }

      const classifications = parseBatchClassificationResult(result.content);
      if (!classifications) {
        log.warn('Failed to parse batch classification from response:', result.content.slice(0, 200));
        return {
          success: false,
          error: `Could not parse batch classification from response: ${result.content.slice(0, 120)}`,
          errorKind: 'parse_failed',
        };
      }
      return { success: true, result: classifications };
    },
  };
}
