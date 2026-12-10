import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PromptReplyFormatError } from '@common/aiPromptGuard';
import { AIPromptsService } from './aiPromptsService';

const paths = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => paths.userData } }));

beforeEach(() => {
  paths.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-prompts-'));
});
afterEach(() => {
  fs.rmSync(paths.userData, { recursive: true, force: true });
});

describe('AIPromptsService reply format', () => {
  it('refuses to save a prompt that does not show the JSON reply', () => {
    const service = new AIPromptsService();
    expect(() => service.setPrompt('live', 'Write me a poem.', 'simple')).toThrow(PromptReplyFormatError);
    expect(() => service.setPrompt('live', 'Classification criteria: slide or not_slide.', 'simple')).toThrow(PromptReplyFormatError);
    expect(service.isCustomized('live', 'simple')).toBe(false);
    const ok = 'Reply {"classification": "slide"} or {"classification": "not_slide"}.';
    service.setPrompt('live', ok, 'simple');
    expect(service.getPrompt('live', 'simple')).toBe(ok);
  });

  it('sends the default for a stored custom prompt without the JSON reply, keeping the stored text', () => {
    fs.writeFileSync(
      path.join(paths.userData, 'ai-prompts.json'),
      JSON.stringify({
        version: 2,
        customized: { simple: { live: false, recorded: true }, distinguish: { live: false, recorded: false } },
        prompts: { simple: { live: '', recorded: 'Tell me a joke.' }, distinguish: { live: '', recorded: '' } },
      }),
    );
    const service = new AIPromptsService();
    expect(service.getPrompts('simple').recorded).toBe('Tell me a joke.');
    expect(service.getPrompt('recorded', 'simple')).toBe(service.getDefaultPrompt('recorded', 'simple'));
  });

  it('every default prompt shows its JSON reply', () => {
    const service = new AIPromptsService();
    for (const variant of ['simple', 'distinguish'] as const) {
      for (const type of ['live', 'recorded'] as const) {
        expect(service.getPrompt(type, variant)).toBe(service.getDefaultPrompt(type, variant));
      }
    }
  });
});
