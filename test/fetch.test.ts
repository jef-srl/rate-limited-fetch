import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getRateLimitedFetch, type DetectThrottle } from '../src/index';

const URL_A = 'https://api.example.com/items';
const JSON_HEADERS = { 'content-type': 'application/json' };

const tooMany = (retryAfter = '2.0') =>
  new Response('{"error":"too many requests"}', { status: 429, headers: { 'Retry-After': retryAfter } });

const ok = (body = '{"ok":true}') => new Response(body, { headers: JSON_HEADERS });

/** Mock fetch that answers from a list of responses and records start times and bodies. */
function mockFetch(responses: (() => Response)[]) {
  const t0 = Date.now();
  const calls: { at: number; url: string; body: string }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const req = input as Request;
    calls.push({ at: Date.now() - t0, url: req.url, body: await req.text() });
    const next = responses.shift();
    return next ? next() : ok();
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('getRateLimitedFetch', () => {
  it('passes requests through and returns the untouched response', async () => {
    const m = mockFetch([() => ok('{"items":[]}')]);
    const f = getRateLimitedFetch({ fetch: m.fn });
    const res = await f(URL_A);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [] });
  });

  it('waits Retry-After on 429 and retries', async () => {
    const m = mockFetch([() => tooMany('2.0')]);
    const onThrottle = vi.fn();
    const f = getRateLimitedFetch({ fetch: m.fn, onThrottle });
    const p = f(URL_A);
    await vi.advanceTimersByTimeAsync(1999);
    expect(m.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const res = await p;
    expect(res.status).toBe(200);
    expect(m.calls.map((c) => c.at)).toEqual([0, 2000]);
    expect(onThrottle).toHaveBeenCalledWith({ url: URL_A, attempt: 1, reason: '429', waitMs: 2000 });
  });

  it('sends the same body again on retry', async () => {
    const m = mockFetch([() => tooMany('1')]);
    const f = getRateLimitedFetch({ fetch: m.fn });
    const body = JSON.stringify({ item: { title: 'Hat' } });
    const p = f(URL_A, { method: 'POST', body, headers: JSON_HEADERS });
    await vi.advanceTimersByTimeAsync(1000);
    await p;
    expect(m.calls.map((c) => c.body)).toEqual([body, body]);
  });

  it('returns the last throttled response after maxRetries', async () => {
    const m = mockFetch([() => tooMany('1'), () => tooMany('1'), () => tooMany('1')]);
    const onThrottle = vi.fn();
    const f = getRateLimitedFetch({ fetch: m.fn, maxRetries: 2, onThrottle });
    const p = f(URL_A);
    await vi.advanceTimersByTimeAsync(5000);
    const res = await p;
    expect(res.status).toBe(429);
    expect(m.calls).toHaveLength(3);
    expect(onThrottle.mock.calls.map(([i]) => i.attempt)).toEqual([1, 2]);
  });

  it('uses defaultRetryAfterMs when Retry-After is missing', async () => {
    const m = mockFetch([() => new Response('', { status: 429 })]);
    const f = getRateLimitedFetch({ fetch: m.fn, defaultRetryAfterMs: 300 });
    const p = f(URL_A);
    await vi.advanceTimersByTimeAsync(300);
    await p;
    expect(m.calls.map((c) => c.at)).toEqual([0, 300]);
  });

  it('uses a custom detector, sync or async, with the response, the request and the attempt', async () => {
    const m = mockFetch([() => new Response('', { status: 503 }), () => new Response('', { status: 503 })]);
    const seen: [number, string, number][] = [];
    const detect: DetectThrottle = (res, req, attempt) => {
      seen.push([res.status, req.url, attempt]);
      return res.status === 503 ? { reason: 'busy', waitMs: 500 } : undefined;
    };
    const onThrottle = vi.fn();
    const asyncDetect: DetectThrottle = async (res, req, attempt) => detect(res, req, attempt);
    const f = getRateLimitedFetch({ fetch: m.fn, detect: asyncDetect, onThrottle });
    const p = f(URL_A);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await p).status).toBe(200);
    expect(m.calls.map((c) => c.at)).toEqual([0, 500, 1000]);
    expect(seen).toEqual([
      [503, URL_A, 1],
      [503, URL_A, 2],
      [200, URL_A, 3],
    ]);
    expect(onThrottle).toHaveBeenLastCalledWith({ url: URL_A, attempt: 2, reason: 'busy', waitMs: 500 });
  });

  it('replaces the default detector, so 429 is no longer retried', async () => {
    const m = mockFetch([() => tooMany('1')]);
    const f = getRateLimitedFetch({ fetch: m.fn, detect: () => undefined });
    expect((await f(URL_A)).status).toBe(429);
    expect(m.calls).toHaveLength(1);
  });

  it('propagates detector errors', async () => {
    const m = mockFetch([]);
    const f = getRateLimitedFetch({
      fetch: m.fn,
      detect: () => {
        throw new Error('bad detector');
      },
    });
    await expect(f(URL_A)).rejects.toThrow('bad detector');
  });

  it('holds back other requests during the pause and retries the throttled one first', async () => {
    const m = mockFetch([() => tooMany('1')]);
    const f = getRateLimitedFetch({ fetch: m.fn, limit: 1 });
    const p1 = f(`${URL_A}?n=1`);
    const p2 = f(`${URL_A}?n=2`);
    await vi.advanceTimersByTimeAsync(999);
    expect(m.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all([p1, p2]);
    expect(m.calls.map((c) => [c.at, new URL(c.url).search])).toEqual([
      [0, '?n=1'],
      [1000, '?n=1'],
      [1000, '?n=2'],
    ]);
  });

  it('applies limit and throttle together', async () => {
    const m = mockFetch([]);
    const f = getRateLimitedFetch({ fetch: m.fn, limit: 1, throttle: 2 });
    const all = Promise.all(Array.from({ length: 4 }, (_, i) => f(`${URL_A}?n=${i}`)));
    await vi.advanceTimersByTimeAsync(1000);
    await all;
    expect(m.calls.map((c) => c.at)).toEqual([0, 0, 1000, 1000]);
  });

  it('rejects a request aborted while waiting', async () => {
    const m = mockFetch([() => tooMany('5')]);
    const f = getRateLimitedFetch({ fetch: m.fn });
    const p1 = f(URL_A);
    await vi.advanceTimersByTimeAsync(0);
    const ctrl = new AbortController();
    const p2 = f(URL_A, { signal: ctrl.signal });
    ctrl.abort();
    await expect(p2).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(5000);
    await p1;
    expect(m.calls).toHaveLength(2);
  });

  it('retries even when discarding the throttled body fails', async () => {
    const broken = {
      status: 429,
      ok: false,
      headers: new Headers({ 'Retry-After': '1' }),
      body: { cancel: () => Promise.reject(new Error('already closed')) },
    } as unknown as Response;
    const m = mockFetch([() => broken]);
    const f = getRateLimitedFetch({ fetch: m.fn });
    const p = f(URL_A);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await p).status).toBe(200);
    expect(m.calls).toHaveLength(2);
  });

  it('propagates network errors without retrying', async () => {
    const fn = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const f = getRateLimitedFetch({ fetch: fn as unknown as typeof fetch });
    await expect(f(URL_A)).rejects.toThrow('Failed to fetch');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('uses globalThis.fetch at call time when no fetch is given', async () => {
    const m = mockFetch([]);
    vi.stubGlobal('fetch', m.fn);
    try {
      const f = getRateLimitedFetch();
      expect((await f(URL_A)).status).toBe(200);
      expect(m.calls).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
