import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET = 1536; // bytes, min+gzip
const file = new URL('../dist/index.js', import.meta.url);

let source;
try {
  source = readFileSync(file);
} catch {
  console.error('dist/index.js not found: run `pnpm build` first');
  process.exit(1);
}

const raw = source.length;
const gzip = gzipSync(source, { level: 9 }).length;
console.log(`dist/index.js: ${raw} B min, ${gzip} B min+gzip (budget ${BUDGET} B)`);

if (gzip > BUDGET) {
  console.error(`Size budget exceeded by ${gzip - BUDGET} B`);
  process.exit(1);
}
