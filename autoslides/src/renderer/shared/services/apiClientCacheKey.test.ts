import { describe, expect, it } from 'vitest';
import { requestCacheKey } from './apiClient';

describe('requestCacheKey', () => {
  it('leaves the course term out of getCourseInfo and getVideoAssets keys', () => {
    expect(requestCacheKey('getCourseInfo', ['70101', 'tok', '2025-2026-2']))
      .toBe(requestCacheKey('getCourseInfo', ['70101', 'tok', null]));
    expect(requestCacheKey('getVideoAssets', ['450101', 'tok', '70101', '2025-2026-2']))
      .toBe(requestCacheKey('getVideoAssets', ['450101', 'tok', '70101', null]));
  });

  it('keeps the arguments that change the answer', () => {
    expect(requestCacheKey('getCourseInfo', ['70101', 'tok', null]))
      .not.toBe(requestCacheKey('getCourseInfo', ['70101', 'other', null]));
    expect(requestCacheKey('getVideoAssets', ['450101', 'tok', '70101', null]))
      .not.toBe(requestCacheKey('getVideoAssets', ['450101', 'tok', '', null]));
    expect(requestCacheKey('getCourseList', ['tok', { page: 1 }]))
      .not.toBe(requestCacheKey('getCourseList', ['tok', { page: 2 }]));
  });
});
