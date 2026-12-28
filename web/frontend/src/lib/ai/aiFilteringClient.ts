// AI-filtering provider resolution + response parsing.
// Web analogue of autoslides/src/main/ai/aiFilteringService.ts, LLM-only:
// one image per request, or a batch in one request. Two service types:
//  - builtin: same-origin `/api/ai/classify` with only the images (this host
//    writes the prompt and passes it to its AI service), keyed by the user's
//    own login token (same gate as desktop: configured iff signed in);
//  - custom: any OpenAI-compatible endpoint (must allow browser CORS).

import { configStore } from '../../stores/configStore';
import { authStore } from '../../stores/authStore';
import type { ClassificationValue, ClassifierCallbacks, SingleClassificationResult, UnifiedClassificationResult } from '../postProcessing/types';
import { DISTINGUISH_BATCH_PROMPT, DISTINGUISH_LIVE_PROMPT } from './prompt';
import { chatCompletionWithImage, type ChatImageRequest } from './llmClient';
import { createLogger } from '../logger';

const log = createLogger('AIFiltering');

/** Whether the selected service type has the credentials it needs. */
export function isAIFilteringConfigured(): boolean {
  switch (configStore.aiServiceType) {
    case 'builtin':
      return !!authStore.token.value;
    case 'custom':
      return !!configStore.aiCustomBaseUrl && !!configStore.aiCustomApiKey && !!configStore.aiCustomModel;
    default:
      return false;
  }
}

/**
 * Enabled in settings AND usable — the runner's phase-3 gate. Off in the WebVPN
 * edition: it has no AI settings, and phase 3 needs the auto-crop worker.
 */
export function isAIFilteringActive(): boolean {
  return !__WEBVPN__ && configStore.aiFilteringEnabled && isAIFilteringConfigured();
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

type RequestContext =
  | { kind: 'builtin'; token: string }
  | { kind: 'custom'; baseUrl: string; apiKey: string; model: string };

function resolveRequestContext(token: string | undefined): RequestContext {
  switch (configStore.aiServiceType) {
    case 'builtin': {
      if (!token) throw new Error('Builtin AI service requires a signed-in user token');
      return { kind: 'builtin', token };
    }
    case 'custom':
      return {
        kind: 'custom',
        baseUrl: configStore.aiCustomBaseUrl.replace(/\/+$/, ''),
        apiKey: configStore.aiCustomApiKey,
        model: configStore.aiCustomModel,
      };
    default:
      throw new Error(`Unknown AI service type: ${String(configStore.aiServiceType)}`);
  }
}

/** The request for one classification: the prompt goes only to a custom provider. */
function buildRequest(ctx: RequestContext, mode: 'single' | 'batch', base64Images: string[]): ChatImageRequest {
  if (ctx.kind === 'builtin') return { kind: 'builtin', token: ctx.token, mode, base64Images };
  return {
    ...ctx,
    prompt: mode === 'single' ? DISTINGUISH_LIVE_PROMPT : DISTINGUISH_BATCH_PROMPT,
    base64Images,
  };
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

      const result = await chatCompletionWithImage(
        buildRequest(ctx, 'single', [base64Image]),
        (content) => parseClassificationResult(content) !== null,
      );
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

      const result = await chatCompletionWithImage(
        buildRequest(ctx, 'batch', base64Images),
        (content) => parseBatchClassificationResult(content) !== null,
      );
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
