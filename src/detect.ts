import type { Throttled } from './types';

/** Parses a `Retry-After` header (seconds, possibly decimal, or HTTP date) into ms. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value || !value.trim()) return undefined;
  const seconds = Number(value);
  if (!isNaN(seconds)) return seconds >= 0 ? Math.ceil(seconds * 1000) : undefined;
  const date = Date.parse(value);
  return isNaN(date) ? undefined : Math.max(0, date - now);
}

/** Default detector: HTTP 429, waiting for `Retry-After` when present. */
export const detect429 = (res: Response): Throttled | undefined =>
  res.status === 429 ? { reason: '429', waitMs: parseRetryAfter(res.headers.get('retry-after')) } : undefined;
