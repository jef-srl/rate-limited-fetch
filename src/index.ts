import { detect429 } from './detect';
import { createScheduler } from './scheduler';
import type { RateLimitedFetchOptions, ThrottleInfo } from './types';

export { detect429, parseRetryAfter } from './detect';
export type { DetectThrottle, RateLimitedFetchOptions, ThrottleInfo, Throttled } from './types';

/**
 * Returns a `fetch` that limits concurrency (`limit`), start rate (`throttle` per second)
 * and, when `detect` reports a rate limit (HTTP 429 by default), pauses every request of
 * this instance and retries the throttled one first once the wait is over.
 */
export function getRateLimitedFetch(options: RateLimitedFetchOptions = {}): typeof fetch {
  const {
    limit,
    throttle,
    fetch: customFetch,
    detect = detect429,
    maxRetries = 5,
    defaultRetryAfterMs = 1000,
    onThrottle,
  } = options;
  const scheduler = createScheduler(limit, throttle);

  // Never call fetch as a method of another object: "Illegal invocation" in browsers/extensions.
  const send = (req: Request): Promise<Response> => (customFetch ? customFetch(req) : globalThis.fetch(req));

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    for (let attempt = 1; ; attempt++) {
      const [res, info] = await scheduler.schedule(
        async (): Promise<[Response, ThrottleInfo | undefined]> => {
          const res = await send(request.clone());
          const throttled = await detect(res, request, attempt);
          if (!throttled) return [res, undefined];
          const waitMs = throttled.waitMs || defaultRetryAfterMs;
          // Pause before releasing the slot, so no queued request slips through.
          scheduler.pause(waitMs);
          return [res, { ...throttled, waitMs, url: request.url, attempt }];
        },
        request.signal,
        attempt > 1
      );
      if (!info || attempt > maxRetries) return res;
      onThrottle?.(info);
      res.body?.cancel().catch(() => {});
    }
  };
}
