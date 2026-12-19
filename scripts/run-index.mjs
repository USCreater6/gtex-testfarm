// Adds one run to runs/index.json (newest first, last 200 kept). The dashboard's run history reads it.
// Usage: node scripts/run-index.mjs <index.json> <report.json> <reason> <runId> [kind]
import { readFileSync, writeFileSync } from 'node:fs';

const [indexFile, reportFile, reason = 'manual', runId, kind = 'load'] = process.argv.slice(2);
let list = [];
try {
  list = JSON.parse(readFileSync(indexFile, 'utf8'));
  if (!Array.isArray(list)) list = [];
} catch {}
const r = JSON.parse(readFileSync(reportFile, 'utf8'));
const row = {
  runId,
  kind,
  at: r.at ?? new Date().toISOString(),
  reason,
  profile: r.profile ?? null,
  appVersion: r.appVersion ?? 'unknown',
  result: r.result,
  maxUsers: r.maxUsers ?? null,
  breakPoint: r.breakPoint ?? null,
  breaksFirst: r.breaksFirst ?? null,
  p95: r.latencyMs?.p95 ?? null,
  errorRate: r.errorRate ?? null,
  passed: r.passed ?? null,
  failed: r.failed ?? null,
  signInMs: r.checks?.find((c) => /^Sign-in/.test(c.check))?.value ?? null,
  errors: r.messages?.errors ?? null,
};
list = [row, ...list.filter((x) => !(x.runId === runId && x.kind === kind))].slice(0, 200);
writeFileSync(indexFile, JSON.stringify(list, null, 1));
console.log(`Run list now has ${list.length} runs`);
