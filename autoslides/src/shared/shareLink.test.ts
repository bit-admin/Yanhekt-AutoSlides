import { describe, it, expect } from 'vitest';
import { SHARE_ORIGIN } from './serviceUrls';
import {
  COSS_HOST,
  encodeSharePayload,
  decodeSharePayload,
  buildSharePayload,
  buildShareUrl,
  parseCossImageUrl,
  parseShareLink,
  shareImages,
  encodeShareTimeline,
  decodeShareTimeline,
  payloadHasTimeline,
  type SharePayload,
} from './shareLink';

const image = (h: string, prefix = '2026/6', ext = 'png') => `${COSS_HOST}/images/${prefix}/${h}.${ext}`;
const IDS = { courseId: '70101', sessionId: '850101' };
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = '0123456789abcdef0123456789abcdef';

/** base64url of a string, for hand-made fragments. */
const b64 = (text: string) => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('shareLink codec', () => {
  it('round-trips a payload through encode → decode', () => {
    const payload: SharePayload = { v: 4, c: '70101', s: '850101', p: '2026/6', h: [A, C] };
    expect(decodeSharePayload(encodeSharePayload(payload))).toEqual(payload);
  });

  it('decodes a fragment with or without a leading #', () => {
    const payload: SharePayload = { v: 4, c: '1', p: '2026/6', h: [C] };
    const frag = encodeSharePayload(payload);
    expect(decodeSharePayload(frag)).toEqual(payload);
    expect(decodeSharePayload('#' + frag)).toEqual(payload);
  });

  it('writes a JSON header and the raw md5 bytes as two base64url parts', () => {
    const frag = encodeSharePayload({ v: 4, p: '2026/6', h: [A, B] });
    const [header, hashes] = frag.split('.');
    expect(JSON.parse(atob(header.replace(/-/g, '+').replace(/_/g, '/')))).toEqual({ v: 4, p: '2026/6' });
    // 32 bytes → 43 base64url characters.
    expect(hashes).toHaveLength(43);
  });

  it('rejects junk, other versions, earlier link shapes and bad fields', () => {
    const hashes = encodeSharePayload({ v: 4, p: '2026/6', h: [A] }).split('.')[1];
    const withHeader = (header: object, tail = hashes) => `${b64(JSON.stringify(header))}.${tail}`;
    expect(decodeSharePayload('')).toBeNull();
    expect(decodeSharePayload('not-base64!!')).toBeNull();
    // The earlier shape: base64 JSON with short hashes and no second part.
    expect(decodeSharePayload(b64('{"v":3,"p":"2026/6","n":7,"h":"abc1234","t":"0:0"}'))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 3, p: '2026/6' }))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, p: '2026/6' }, ''))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, p: '2026/6' }, 'AAAA'))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, p: '../x' }))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, c: 'nope', p: '2026/6' }))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, p: '2026/6', o: { 0: '../x' } }))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, p: '2026/6', o: { 1: '2026/7' } }))).toBeNull();
    expect(decodeSharePayload(withHeader({ v: 4, p: '2026/6', e: { 0: 'p/ng' } }))).toBeNull();
    expect(decodeSharePayload(`${withHeader({ v: 4, p: '2026/6' })}.extra`)).toBeNull();
  });

  it('parses coss image URLs and ignores others', () => {
    expect(parseCossImageUrl(image(A))).toEqual({ prefix: '2026/6', hash: A, ext: 'png' });
    expect(parseCossImageUrl('https://example.com/foo.png')).toBeNull();
    expect(parseCossImageUrl(`https://example.com/images/2026/6/${A}.png`)).toBeNull();
    expect(parseCossImageUrl(`${COSS_HOST}/images/cover.png`)).toBeNull();
    expect(parseCossImageUrl(image(B, '2025/12', 'jpg'))).toEqual({ prefix: '2025/12', hash: B, ext: 'jpg' });
  });

  it('builds a payload with ids, the dominant folder, and sparse folder and extension entries', () => {
    const payload = buildSharePayload(IDS, [
      image(A),
      image(B, '2025/12'),
      image(C, '2026/6', 'jpg'),
      'https://example.com/not-coss.png',
    ]);
    expect(payload).toEqual({
      v: 4, c: '70101', s: '850101', p: '2026/6', h: [A, B, C], o: { 1: '2025/12' }, e: { 2: 'jpg' },
    });
    expect(decodeSharePayload(encodeSharePayload(payload))).toEqual(payload);
  });

  it('records a live broadcast id without inventing a session', () => {
    const payload = buildSharePayload({ courseId: '71001', liveId: '760952' }, [image(A)]);
    expect(payload).toMatchObject({ v: 4, c: '71001', l: '760952' });
    expect(payload.s).toBeUndefined();
  });

  it('builds every image URL back from the payload, in order', () => {
    const urls = [image(A), image(B, '2025/12'), image(C, '2026/6', 'jpg')];
    const payload = decodeSharePayload(encodeSharePayload(buildSharePayload(IDS, urls)))!;
    expect(shareImages(payload).map((img) => img.url)).toEqual(urls);
    expect(shareImages(payload)[1]).toEqual({ index: 1, prefix: '2025/12', hash: B, ext: 'png', url: urls[1] });
  });

  it('parseShareLink reads long, short and bare links on the share host only', () => {
    const url = buildShareUrl(buildSharePayload(IDS, [image(A)]));
    const frag = url.split('#')[1];
    expect(parseShareLink(url)).toEqual({ fragment: frag });
    expect(parseShareLink(`  ${url}\n`)).toEqual({ fragment: frag });
    expect(parseShareLink(`${SHARE_ORIGIN}/v1/#${frag}`)).toEqual({ fragment: frag });
    expect(parseShareLink(`${SHARE_ORIGIN}/v1/s/k1erPIw4WM`)).toEqual({ shortId: 'k1erPIw4WM' });
    expect(parseShareLink(`${SHARE_ORIGIN}/v1/s/k1erPIw4WM/`)).toEqual({ shortId: 'k1erPIw4WM' });
    expect(parseShareLink(frag)).toEqual({ fragment: frag });
    expect(parseShareLink('')).toBeNull();
    expect(parseShareLink('https://example.com/v1')).toBeNull();
    expect(parseShareLink(`https://example.com/v1#${frag}`)).toBeNull();
    expect(parseShareLink('https://share.ruc.edu.kg/v1/s/k1erPIw4WM')).toBeNull();
    expect(parseShareLink(`${SHARE_ORIGIN}/elsewhere#${frag}`)).toBeNull();
    // A single base64url word was the earlier bare shape.
    expect(parseShareLink('eyJ2IjozfQ')).toBeNull();
  });

  it('buildShareUrl produces a fragment link on the share origin', () => {
    const url = buildShareUrl(buildSharePayload(IDS, [image(B)]));
    expect(url.startsWith(`${SHARE_ORIGIN}/v1#`)).toBe(true);
    const payload = decodeSharePayload(url.split('#')[1]);
    expect(payload).toMatchObject({ c: '70101', s: '850101', h: [B] });
  });

  it('round-trips a payload with a delta timeline', () => {
    const payload: SharePayload = {
      v: 4, c: '61841', s: '751112', p: '2026/8', h: [A, B, C], t: '0:0,1:165,2:475,1:12',
    };
    const decoded = decodeSharePayload(encodeSharePayload(payload));
    expect(decoded).toEqual(payload);
    expect(payloadHasTimeline(decoded!)).toBe(true);
  });

  it('rejects a malformed or out-of-range timeline', () => {
    const base: SharePayload = { v: 4, p: '2026/8', h: [A, B] };
    expect(decodeSharePayload(encodeSharePayload({ ...base, t: 'nope' }))).toBeNull();
    expect(decodeSharePayload(encodeSharePayload({ ...base, t: '' }))).toBeNull();
    expect(decodeSharePayload(encodeSharePayload({ ...base, t: '9:0' }))).toBeNull();
  });

  it('keeps t only when it is valid for the kept images', () => {
    const built = buildSharePayload(IDS, [image(A)], { t: '0:0,0:10' });
    expect(built.t).toBe('0:0,0:10');
    expect(payloadHasTimeline(built)).toBe(true);
    const skipped = buildSharePayload(IDS, [image(A)], { t: '3:0' });
    expect(skipped.t).toBeUndefined();
    expect(payloadHasTimeline(skipped)).toBe(false);
  });

  it('encodes and decodes timeline deltas to absolute cues', () => {
    const cues: Array<[number, number]> = [[0, 0], [1, 165], [2, 640], [1, 652]];
    const t = encodeShareTimeline(cues);
    expect(t).toBe('0:0,1:165,2:475,1:12');
    expect(decodeShareTimeline(t)).toEqual(cues);
    expect(decodeShareTimeline('')).toBeNull();
    expect(decodeShareTimeline('1:-4')).toBeNull();
  });
});
