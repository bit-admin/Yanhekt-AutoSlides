import { describe, expect, it } from 'vitest';
import { missingReplyFormats, requiredReplyFormats } from './aiPromptGuard';

const examples = (shape: 'live' | 'recorded', variant: 'simple' | 'distinguish') =>
  requiredReplyFormats(shape, variant).map((format) => format.example);

describe('aiPromptGuard', () => {
  it('asks for a JSON reply per class in each shape', () => {
    expect(examples('live', 'simple')).toEqual(['{"classification": "slide"}', '{"classification": "not_slide"}']);
    expect(examples('live', 'distinguish')).toEqual([
      '{"classification": "slide"}',
      '{"classification": "not_slide"}',
      '{"classification": "may_be_slide_edit"}',
    ]);
    expect(examples('recorded', 'simple')).toEqual(['{"image_0": "…"}', '"image_N": "slide"', '"image_N": "not_slide"']);
    expect(examples('recorded', 'distinguish')).toEqual([
      '{"image_0": "…"}',
      '"image_N": "slide"',
      '"image_N": "not_slide"',
      '"image_N": "may_be_slide_edit"',
    ]);
  });

  it('does not count the words in prose', () => {
    const prose = '**Classification criteria:** decide between slide and not_slide; use image_0, image_1 for the classification.';
    expect(missingReplyFormats(prose, 'live', 'simple')).toEqual(['{"classification": "slide"}', '{"classification": "not_slide"}']);
    expect(missingReplyFormats(prose, 'recorded', 'simple')).toHaveLength(3);
    expect(missingReplyFormats('"classification": "slide" without braces', 'live', 'simple')).toHaveLength(2);
  });

  it('accepts the JSON with any spacing', () => {
    const live = 'Reply {"classification":"slide"} or {\n  "classification" : "not_slide"\n}';
    expect(missingReplyFormats(live, 'live', 'simple')).toEqual([]);
    expect(missingReplyFormats(live, 'live', 'distinguish')).toEqual(['{"classification": "may_be_slide_edit"}']);
    const batch = 'Format: {"image_0": "slide", "image_1": "not_slide", "image_2":"may_be_slide_edit"}';
    expect(missingReplyFormats(batch, 'recorded', 'distinguish')).toEqual([]);
  });

  it('wants the batch object to start at image_0', () => {
    expect(missingReplyFormats('{"image_1": "slide", "image_2": "not_slide"}', 'recorded', 'simple')).toEqual(['{"image_0": "…"}']);
  });
});
