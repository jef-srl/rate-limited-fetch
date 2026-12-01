import { describe, expect, it } from 'vitest';
import { detect429, parseRetryAfter } from '../src/detect';

describe('parseRetryAfter', () => {
  it('parses integer and decimal seconds', () => {
    expect(parseRetryAfter('2')).toBe(2000);
    expect(parseRetryAfter('2.0')).toBe(2000);
    expect(parseRetryAfter('0.25')).toBe(250);
  });

  it('parses an HTTP date relative to now', () => {
    const now = Date.parse('Tue, 01 Dec 2026 10:00:00 GMT');
    expect(parseRetryAfter('Tue, 01 Dec 2026 10:00:03 GMT', now)).toBe(3000);
    expect(parseRetryAfter('Tue, 01 Dec 2026 09:00:00 GMT', now)).toBe(0);
  });

  it('returns undefined for missing or invalid values', () => {
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('')).toBeUndefined();
    expect(parseRetryAfter('  ')).toBeUndefined();
    expect(parseRetryAfter('-1')).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();
  });
});

describe('detect429', () => {
  it('detects 429 with or without Retry-After', () => {
    const withHeader = new Response('', { status: 429, headers: { 'Retry-After': '2.0' } });
    expect(detect429(withHeader)).toEqual({ reason: '429', waitMs: 2000 });
    expect(detect429(new Response('', { status: 429 }))).toEqual({ reason: '429', waitMs: undefined });
  });

  it('ignores other statuses', () => {
    expect(detect429(new Response('', { status: 200 }))).toBeUndefined();
    expect(detect429(new Response('', { status: 503, headers: { 'Retry-After': '1' } }))).toBeUndefined();
  });
});
