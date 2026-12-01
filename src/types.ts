export interface Throttled {
  /** Short label passed to `onThrottle`, e.g. `'429'`. */
  reason: string;
  /** How long every request of this fetch instance is held back, in ms. `defaultRetryAfterMs` when 0 or omitted. */
  waitMs?: number;
}

/**
 * Tells whether a response was rate limited. Returns `undefined` when it was not.
 * It runs while the request still holds its slot, so keep it fast, and it must never consume
 * `res`: read `res.clone()` instead. `attempt` is 1 for the first response, 2 for the first retry, ...
 */
export type DetectThrottle = (
  res: Response,
  req: Request,
  attempt: number
) => Throttled | undefined | Promise<Throttled | undefined>;

export interface ThrottleInfo extends Throttled {
  url: string;
  /** 1 for the first retry, 2 for the second, ... */
  attempt: number;
  /** The wait actually applied, in ms. */
  waitMs: number;
}

export interface RateLimitedFetchOptions {
  /** Max concurrent requests (like p-limit). Unlimited when omitted. */
  limit?: number;
  /** Max requests started per second (like p-throttle with interval 1000). Unlimited when omitted. */
  throttle?: number;
  /** fetch implementation to wrap. Defaults to `globalThis.fetch`, resolved at call time. */
  fetch?: typeof fetch;
  /** Rate limit detector. Default `detect429` (HTTP 429 with `Retry-After`). */
  detect?: DetectThrottle;
  /** Retries after a throttled response before giving up and returning it. Default 5. */
  maxRetries?: number;
  /** Wait used when the detector does not say how long to wait. Default 1000 ms. */
  defaultRetryAfterMs?: number;
  /** Called before each retry. */
  onThrottle?: (info: ThrottleInfo) => void;
}
