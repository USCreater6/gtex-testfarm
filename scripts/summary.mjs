// Writes summary.json: the test user numbers that the GTex admin desk and the public count page show.
// No names, no keys in it. Usage: node scripts/summary.mjs <work dir>
// The work dir holds what farm-state.sh downloaded from R2: index.json (run list), tested/*.json
// (demo accounts each run tested), running/*.json (runs going on now) and prev.json (the last summary).
// Optional: TEST_API_URL + TEST_KEY to add how many test accounts the test server holds right now.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const GOAL = /^\d{1,7}$/.test(process.env.FARM_GOAL ?? '') ? Number(process.env.FARM_GOAL) : 20000;
const STALE_MS = 6 * 3600_000; // a run that never cleared its flag (cancelled hard) stops counting as running

const dir = process.argv[2] ?? '.';
const json = (f, fallback) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};
const files = (d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => json(path.join(d, f), null)).filter(Boolean) : []);

const tested = files(path.join(dir, 'tested'));
const testedTotal = tested.reduce((a, t) => a + (Number.isInteger(t.accounts) && t.accounts > 0 ? t.accounts : 0), 0);
const now = Date.now();
const running = files(path.join(dir, 'running'))
  .filter((r) => now - Date.parse(r.since) < STALE_MS)
  .map((r) => ({ kind: r.kind === 'phones' ? 'phones' : 'load', since: r.since }));

const prev = json(path.join(dir, 'prev.json'), {});
// A raised goal (FARM_GOAL) clears the old "reached" time, so the farm runs again until the new goal.
const goalReachedAt = testedTotal < GOAL ? null : prev.goal === GOAL && prev.goalReachedAt ? prev.goalReachedAt : new Date().toISOString();

let lastRun = null;
const [r] = json(path.join(dir, 'index.json'), []);
if (r) {
  const phones = r.kind === 'devices';
  lastRun = {
    kind: phones ? 'phones' : 'load',
    at: r.at,
    result: String(r.result ?? 'unknown').slice(0, 40),
    users: phones ? (r.passed ?? 0) + (r.failed ?? 0) : (r.maxUsers ?? null),
    passed: phones ? (r.passed ?? null) : null,
    failed: phones ? (r.failed ?? null) : null,
    failedMsgPct: phones ? null : (r.errorRate ?? null),
    delayP95Ms: phones ? null : (r.p95 ?? null),
    signInMs: phones ? (r.signInMs ?? null) : null,
  };
}

let testAccounts = Number.isInteger(prev.testAccounts) ? prev.testAccounts : 0;
const testHostOk = (() => {
  try {
    const u = new URL(process.env.TEST_API_URL || '');
    return u.protocol === 'https:' && u.hostname.toLowerCase() === (process.env.TEST_API_HOST || 'test-api.gtex.gaurilabs.com').toLowerCase();
  } catch {
    return false;
  }
})();
// Only to the test server's exact name; otherwise the last known count stays.
if (testHostOk && process.env.TEST_KEY) {
  try {
    const res = await fetch(process.env.TEST_API_URL.replace(/\/$/, '') + '/test/status', {
      headers: { 'x-gtex-test-key': process.env.TEST_KEY },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) testAccounts = Number((await res.json()).testAccounts) || 0;
  } catch {}
}

const out = { testAccounts, phoneAccounts: null, testedTotal, goal: GOAL, goalReachedAt, running, lastRun, updatedAt: new Date().toISOString() };
writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(out));
console.log(JSON.stringify(out));
