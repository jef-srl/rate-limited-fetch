import { detect429 } from './detect';
import { createScheduler } from './scheduler';
import type { RateLimitedFetchOptions, ThrottleInfo } from './types';

export { detect429, parseRetryAfter } from './detect';
export type { DetectThrottle, RateLimitedFetchOptions, ThrottleInfo, Throttled } from './types';

/**
 * Makes a new `fetch` that limits concurrency (`limit`), start rate (`throttle` per second)
 * and, when `detect` reports a rate limit (HTTP 429 by default), pauses every request of
 * this instance and retries the throttled one first once the wait is over.
 * Every call makes an independent instance: queue, throttle window and pause are never shared.
 */
export function makeRateLimitedFetch(options: RateLimitedFetchOptions = {}): typeof fetch {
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
  // Frees the connection of a response the caller will never see.
  const discard = (res: Response): void => void res.body?.cancel().catch(() => {});

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    for (let attempt = 1; ; attempt++) {
      const [res, info] = await scheduler.schedule(
        async (): Promise<[Response, ThrottleInfo | undefined]> => {
          const res = await send(request.clone());
          let throttled;
          try {
            throttled = await detect(res, request, attempt);
          } catch (error) {
            discard(res);
            throw error;
          }
          if (!throttled) return [res, undefined];
          // Negative, NaN or missing waits fall back to the default, so the pause always holds the queue.
          const waitMs = throttled.waitMs! > 0 ? throttled.waitMs! : defaultRetryAfterMs;
          // Pause before releasing the slot, so no queued request slips through.
          scheduler.pause(waitMs);
          return [res, { ...throttled, waitMs, url: request.url, attempt }];
        },
        request.signal,
        attempt > 1
      );
      if (!info || attempt > maxRetries) return res;
      discard(res);
      // A failing callback must not abandon the retry: the pause is already set for everyone.
      try {
        onThrottle?.(info);
      } catch {
        // ignored, like p-throttle's onDelay
      }
    }
  };
}
