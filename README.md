# rate-limited-fetch

[![npm](https://img.shields.io/npm/v/rate-limited-fetch)](https://www.npmjs.com/package/rate-limited-fetch)
[![CI](https://github.com/jef-srl/rate-limited-fetch/actions/workflows/ci.yml/badge.svg)](https://github.com/jef-srl/rate-limited-fetch/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/rate-limited-fetch)](LICENSE)

A tiny rate-limited `fetch`. It has zero dependencies and weighs about 1 KB min+gzip. It runs in Node ≥ 18, in browsers and in browser extensions (MV3 service workers and content scripts).

- **`limit`** caps how many requests run at the same time, like p-limit.
- **`throttle`** caps how many requests start per second, like p-throttle with `interval: 1000`.
- **Rate limits**: when a response is rate limited, it pauses **every** request of the instance, then retries the throttled request first. By default this means HTTP 429, waiting for `Retry-After` (decimal seconds or an HTTP date). Pass `detect` to recognise any other signal.

For Shopify and Akeneo, use the presets listed in [Related projects](#related-projects), which build on this package.

## Install

```sh
npm install rate-limited-fetch
# or
pnpm add rate-limited-fetch
```

## Usage

```ts
import { makeRateLimitedFetch } from 'rate-limited-fetch';

const apiFetch = makeRateLimitedFetch({ limit: 4, throttle: 2 });

const res = await apiFetch('https://api.example.com/items');
```

The returned function is `typeof fetch`, so you can pass it to any client that accepts a custom fetch.

## Options

| Option                | Default            | Description                                                                                                     |
| --------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `limit`               | unlimited          | Max concurrent requests. An integer ≥ 1, otherwise `makeRateLimitedFetch` throws a `TypeError`                  |
| `throttle`            | unlimited          | Max requests started per second. An integer ≥ 1, otherwise `makeRateLimitedFetch` throws a `TypeError`          |
| `fetch`               | `globalThis.fetch` | fetch implementation, resolved on every call                                                                    |
| `detect`              | `detect429`        | Rate limit detector, see below                                                                                  |
| `maxRetries`          | `5`                | Retries after a throttled response. When they run out, the last throttled response is returned without throwing |
| `defaultRetryAfterMs` | `1000`             | Wait used when the detector does not say how long to wait                                                       |
| `onThrottle`          | —                  | `({ url, attempt, waitMs, reason }) => void`, called before each retry. Errors it throws are ignored            |

## Custom detectors

A detector receives the response, the request and the attempt number (1 for the first response, 2 for the first retry, and so on), and returns `undefined` when the response is not rate limited, or `{ reason, waitMs? }` when it is. It may be async. When `waitMs` is 0, negative or missing, `defaultRetryAfterMs` is used.

```ts
import { detect429, makeRateLimitedFetch, type DetectThrottle } from 'rate-limited-fetch';

const detect: DetectThrottle = async (res, req) => {
  const throttled = detect429(res);
  if (throttled) return throttled;
  if (res.status === 503) return { reason: '503', waitMs: 5000 };
  if (res.ok && new URL(req.url).pathname === '/graphql') {
    const body = await res.clone().json(); // never consume `res` itself
    if (body.errors?.some((e: { code?: string }) => e.code === 'RATE_LIMITED')) return { reason: 'graphql' };
  }
};

const apiFetch = makeRateLimitedFetch({ limit: 4, detect });
```

- **Never consume `res`**: read `res.clone()`, otherwise the caller receives a used body.
- The detector runs while the request still holds its slot, so the pause is set before any queued request can start. Keep it fast.
- If the detector throws, the response body is cancelled and the error is passed to the caller.
- `attempt` lets a detector back off, for example doubling the wait when the API does not send `Retry-After`.
- Passing `detect` replaces `detect429`. Call it from your detector to keep handling 429.

## How it works

- Each call to `makeRateLimitedFetch` makes an independent instance: its own queue, throttle window and pause, shared with no other instance. Share one instance per API key or per host, depending on how the API applies its limits.
- When a limit is hit, the pause is set before the request releases its slot, so no queued request slips through. In-flight requests can extend the pause but never shorten it.
- The request body is cloned on every attempt, so POST requests are retried correctly.
- An `AbortSignal` that fires while the request is queued removes it from the queue and rejects with `signal.reason`.
- Network errors are passed to the caller and never retried.
- Each request runs in the async context of its caller, so `AsyncLocalStorage` and tracing (e.g. OpenTelemetry) see the right request even after waiting in the queue.
- Queuing, dequeuing and aborting cost O(1), so tens of thousands of queued requests stay fast.
- `parseRetryAfter` and `detect429` are exported as well.

## Related projects

- [`shopify-fetch-limited`](https://www.npmjs.com/package/shopify-fetch-limited): preset for the Shopify APIs. Handles HTTP 429 and GraphQL `THROTTLED`.
- [`akeneo-fetch-limited`](https://www.npmjs.com/package/akeneo-fetch-limited): preset for the Akeneo Cloud APIs. Handles HTTP 429 with `Retry-After` or an exponential backoff.

## Development

Requires Node ≥ 22 and pnpm.

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test:coverage   # 100% coverage enforced
pnpm build && pnpm size && pnpm smoke               # tsdown → dist/, ≤ 1.5 KB gzip, runtime smoke test
```

To release, run `pnpm release` ([release-it](https://github.com/release-it/release-it)). It bumps the version, updates `CHANGELOG.md`, then tags and pushes. The tag triggers the GitHub Actions workflow that publishes to npm with provenance and creates the GitHub release. See [CLAUDE.md](CLAUDE.md#release).

## License

[MIT](LICENSE) © JEF S.r.l.
