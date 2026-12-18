// Writes state/summary.json: the test user numbers that the GTex admin desk shows.
// Runs at the end of every farm run while the test server is still on. No names, no keys in it.
// Usage: node scripts/summary.mjs <runs index.json> <out.json>
// Needs: TEST_API_URL, TEST_KEY, APP_PREFIX (default tp).
import { readFileSync, writeFileSync } from 'node:fs';

const [indexFile, outFile = 'summary.json'] = process.argv.slice(2);
const api = process.env.TEST_API_URL;
const key = process.env.TEST_KEY;
const prefix = process.env.APP_PREFIX || 'tp';

async function call(path, body) {
  const r = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-gtex-test-key': key, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
}

const status = await call('/test/status');
let phoneAccounts = null;
try {
  const { sessions } = await call('/test/sessions', { prefix, offset: 0, limit: 500 });
  phoneAccounts = new Set(sessions.map((s) => s.username)).size;
} catch {}

let lastRun = null;
try {
  const [r] = JSON.parse(readFileSync(indexFile, 'utf8'));
  if (r) lastRun = { kind: r.kind === 'devices' ? 'phones' : 'load', at: r.at, result: r.result, users: r.kind === 'devices' ? (r.passed ?? 0) + (r.failed ?? 0) : r.maxUsers };
} catch {}

const out = {
  testAccounts: Number(status.testAccounts) || 0,
  phoneAccounts,
  lastRun,
  updatedAt: new Date().toISOString(),
};
writeFileSync(outFile, JSON.stringify(out));
console.log(JSON.stringify(out));
