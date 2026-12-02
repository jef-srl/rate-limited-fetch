// Runtime smoke test of the built package, dependency free: runs on every supported Node
// version (>= 18), including those the dev tooling no longer supports.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const esm = await import('../dist/index.js');
const cjs = createRequire(import.meta.url)('../dist/index.cjs');

for (const [format, { makeRateLimitedFetch }] of [
  ['esm', esm],
  ['cjs', cjs],
]) {
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    if (calls === 1) {
      res.writeHead(429, { 'Retry-After': '0.2' }).end();
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const throttled = [];
    const f = makeRateLimitedFetch({ limit: 2, throttle: 5, onThrottle: (i) => throttled.push(i) });
    const started = Date.now();
    const res = await f(`http://127.0.0.1:${port}/items`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(calls, 2);
    assert.equal(throttled.length, 1);
    assert.ok(Date.now() - started >= 190, 'waited for Retry-After');
    console.log(`smoke ${format}: ok (node ${process.version})`);
  } finally {
    server.close();
  }
}
