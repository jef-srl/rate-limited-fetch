# CLAUDE.md

`rate-limited-fetch` is a TypeScript library published on npm (MIT). It exposes `makeRateLimitedFetch(options?)`, which returns a `typeof fetch` that limits concurrency (`limit`) and starts per second (`throttle`). When the `detect` function reports a rate limit (default `detect429`: HTTP 429 with `Retry-After`) it pauses every request of that instance and retries.

`shopify-fetch-limited` (repo `jef-srl/shopify-fetch-limited`) and `akeneo-fetch-limited` (repo `jef-srl/akeneo-fetch-limited`) depend on this package and only add a detector. Behaviour changes here affect them: check both after a release. The three READMEs list each other under "Related projects": keep them in sync.

## Commands

Requires Node ≥ 22 for the dev tooling and pnpm (version pinned in `packageManager`).

| Command                            | What it does                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| `pnpm format` / `format:check`     | Prettier on the whole repo (`.prettierrc.mjs`, `.prettierignore`)              |
| `pnpm lint` / `lint:fix`           | ESLint on `src` and `test` only, Prettier included as an ESLint rule           |
| `pnpm typecheck`                   | `tsc --noEmit`                                                                 |
| `pnpm test` / `pnpm test:coverage` | vitest, projects `node` and `browser` (happy-dom). Coverage threshold is 100%  |
| `pnpm build`                       | tsdown → `dist/index.{js,cjs,d.ts,d.cts}`                                      |
| `pnpm size`                        | fails if `dist/index.js` exceeds 1536 B min+gzip                               |
| `pnpm smoke`                       | dependency-free runtime test of `dist` (ESM + CJS) against a local HTTP server |

Run `format:check`, `lint`, `typecheck`, `test:coverage`, `build`, `size` and `smoke` before proposing a commit or a PR.

## Layout

- `src/index.ts`: `makeRateLimitedFetch`. Builds a `Request` once and sends `request.clone()` on each attempt. Calls `detect(res, req, attempt)` inside the scheduled job, so the pause is set before the slot is released. Retries go to the head of the queue. A missing, 0 or negative `waitMs` falls back to `defaultRetryAfterMs`. Each call makes an independent instance: no module-level state.
- `src/scheduler.ts`: closure that tracks active requests, a 1 s sliding window of start timestamps, the global `pausedUntil` and a single `setTimeout`. Each task runs after an `await` in `schedule`, so it keeps the caller's async context (`AsyncLocalStorage`). An abort removes the job from the queue.
- `src/queue.ts`: `Queue`, a double-ended queue on a circular doubly linked list. Add at either end, shift and remove a node are all O(1). Don't replace it with an `Array`: `shift` and `splice` become O(n) above about 16k items, so long queues turn quadratic.
- `src/detect.ts`: `parseRetryAfter` and the default detector `detect429`. Detectors never consume the response body; they read `res.clone()`.
- `src/types.ts`: public types.
- `test/`: one file per module. `fetch.test.ts` also runs under happy-dom. Use fake timers and inject a mock `fetch`.
- `scripts/check-size.mjs`, `scripts/smoke.mjs`: plain Node scripts, outside lint and typecheck. They must keep running on Node 18.

## Constraints

- **Zero runtime dependencies.**
- **Size budget: 1.5 KB min+gzip.** Check `pnpm size` after any change to `src`. Prefer closures and plain arrays; a small class is fine when it makes a unit clearer (`Queue` costs about 20 B more than a closure). No `#private` fields: the ES2020 target turns them into WeakMaps.
- **Runs everywhere, extensions included.** Use only `fetch`, `Request`, `Response`, `Headers`, `setTimeout` and `AbortSignal`. No `window`, `process` or Node APIs in `src`, and no `eval` or `new Function` (blocked by the extension CSP). Never call fetch as a method of another object: use `globalThis.fetch(req)` or a free function, otherwise browsers throw "Illegal invocation".
- **Published runtime support is Node ≥ 18.** CI checks it with `scripts/smoke.mjs` on Node 18 and 20, because vitest, tsdown and release-it need Node ≥ 22.
- **100% coverage** of `src` is enforced. Remove unreachable branches instead of excluding them.
- **TypeScript is pinned to `~6.0`** because typescript-eslint 8 does not support TS 7 yet (peer `<6.1`). Upgrade both together.
- **ESLint** uses the flat config with `defineConfig` from `eslint/config` and includes `src` and `test` explicitly (`files` plus `eslint src test`). Don't add ignore lists.
- **Prettier** settings match the team's other libraries: single quotes, `printWidth: 120`, `trailingComma: 'es5'`. ESLint runs it through `eslint-plugin-prettier/recommended`, which also disables conflicting style rules. `CHANGELOG.md` is excluded because release-it generates it. VS Code settings are in `.vscode/settings.json` (format with Prettier, LF line endings).
- **Public API changes** (options, exports, behaviour) must update `README.md`.

## Git conventions

- Commit messages follow Conventional Commits (`feat:`, `fix:`, `chore:`…). release-it computes the version bump and `CHANGELOG.md` from them.
- Make a single commit with all changes. Do not add attribution lines (no `Co-Authored-By`, no "Generated with").
- Never commit tokens or secrets.

## Release

Releases happen in two steps, with no tokens or secrets.

1. **Locally, on a clean `main`:** run `pnpm release`, which uses release-it with `.release-it.json`. Pass `patch`, `minor` or `major` to force the increment; without one, release-it derives it from the Conventional Commits.
   - It runs `lint`, `typecheck` and `test:coverage`.
   - It bumps the version, then runs `build`, `size` and `smoke`.
   - It updates `CHANGELOG.md`, commits `chore: release vX.Y.Z`, creates the annotated tag `vX.Y.Z` and pushes both.
   - It does not publish to npm or create the GitHub release.
2. **On GitHub:** the pushed tag triggers `.github/workflows/publish.yml`.
   - It runs the checks again.
   - It runs `pnpm publish --provenance` through npm trusted publishing (OIDC).
   - It creates the GitHub release, using this version's section of `CHANGELOG.md` as the notes.

`pnpm release --dry-run` shows what would happen without changing anything.

Tags are immutable. The repository ruleset "Immutable release tags" blocks deleting or moving `v*` tags, and GitHub immutable releases are enabled. A wrong release cannot be retagged: fix it with a new version, and `npm deprecate` the bad one if needed.

Trusted publishing must be configured on npmjs.com → package → Settings → Trusted publishing, with GitHub Actions, repo `jef-srl/rate-limited-fetch` and workflow `publish.yml`. npm only allows it once the package exists, so the very first version is published by hand (`npm publish`).
