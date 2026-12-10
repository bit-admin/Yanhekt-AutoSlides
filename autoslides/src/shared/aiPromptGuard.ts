/**
 * The reply format every AI-filtering prompt must spell out. The app reads the
 * model's reply back as JSON (`{"classification": …}` from the single-image
 * prompt, `{"image_0": …, …}` from the batch prompt, with the variant's class
 * names as values), so a prompt has to show that JSON. Naming the words in
 * prose is not enough: "Classification criteria" says nothing about the reply.
 * The built-in AI refuses a prompt without a `"not_slide"` JSON example.
 * Checked when a prompt is saved (Settings) and when one is used (main falls
 * back to the default).
 *
 * 'live' is the single-image prompt, 'recorded' the batch prompt;
 * 'distinguish' adds the third class.
 */

export type PromptShape = 'live' | 'recorded';
export type PromptVariant = 'simple' | 'distinguish';

export interface ReplyFormat {
  /** How the requirement is shown to the user. */
  example: string;
  test: RegExp;
}

const labelsOf = (variant: PromptVariant): string[] =>
  variant === 'distinguish' ? ['slide', 'not_slide', 'may_be_slide_edit'] : ['slide', 'not_slide'];

/** The JSON examples one prompt must contain, in the order they are reported. */
export function requiredReplyFormats(shape: PromptShape, variant: PromptVariant): ReplyFormat[] {
  const labels = labelsOf(variant);
  if (shape === 'live') {
    // One complete reply per class: {"classification": "<label>"}.
    return labels.map((label) => ({
      example: `{"classification": "${label}"}`,
      test: new RegExp(`\\{\\s*"classification"\\s*:\\s*"${label}"\\s*\\}`),
    }));
  }
  // A reply object that starts at image_0, and every class as an image value.
  return [
    {
      example: `{"image_0": "…"}`,
      test: new RegExp(`\\{\\s*"image_0"\\s*:\\s*"(?:${labels.join('|')})"`),
    },
    ...labels.map((label) => ({
      example: `"image_N": "${label}"`,
      test: new RegExp(`"image_\\d+"\\s*:\\s*"${label}"`),
    })),
  ];
}

/** The examples a prompt lacks (empty when it is usable). */
export function missingReplyFormats(prompt: string, shape: PromptShape, variant: PromptVariant): string[] {
  return requiredReplyFormats(shape, variant)
    .filter(({ test }) => !test.test(prompt))
    .map(({ example }) => example);
}

/** Thrown by main when a prompt that does not show the reply format is saved. */
export class PromptReplyFormatError extends Error {
  constructor(readonly missing: string[]) {
    super(`The prompt must show the JSON reply: ${missing.join('; ')}`);
    this.name = 'PromptReplyFormatError';
  }
}
