// Joins the shard summaries of an EntQue farm run into one table per step and finds where it slowed.
// Usage: node entque/report.mjs <folder with shard-*/summary.json> ; writes to $GITHUB_STEP_SUMMARY when set.
import { readdirSync, readFileSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2] || 'results';
const STEPS = [100, 250, 500, 750, 1000, 1500, 2500, 5000, 10000, 20000, 35000, 50000].filter((t) => t <= Number(process.env.MAX_USERS || 50000));
const shards = readdirSync(dir).filter((d) => existsSync(join(dir, d, 'summary.json')))
  .map((d) => JSON.parse(readFileSync(join(dir, d, 'summary.json'), 'utf8')));
const rows = STEPS.map((users, i) => {
  let reqs = 0, fails = 0, p95 = 0, seen = false;
  for (const s of shards) {
    const m = s.metrics || {};
    const r = m[`http_reqs{step:${i}}`]; const e = m[`unexpected_errors{step:${i}}`]; const d = m[`http_req_duration{step:${i}}`];
    if (r && r.count) { seen = true; reqs += r.count; }
    if (e) fails += e.passes || 0;    // a "pass" of unexpected_errors = one unexpected error
    if (d && d['p(95)'] > p95) p95 = d['p(95)'];
  }
  return { users, seen, reqs, errorRate: reqs ? fails / reqs : 0, p95 };
}).filter((r) => r.seen);
const slowed = rows.find((r) => r.errorRate > 0.02 || r.p95 > 3000);
const lastGood = [...rows].reverse().find((r) => r.errorRate <= 0.02 && r.p95 <= 3000);
const md = ['### EntQue step-up load test (free Supabase plan)', '',
  slowed ? `It slowed at **${slowed.users.toLocaleString()} users**. Last step that held: ${lastGood ? lastGood.users.toLocaleString() : 'none'}.`
         : `It held every step it reached (up to ${rows.length ? rows[rows.length - 1].users.toLocaleString() : 0} users).`, '',
  '| Users | Requests | Unexpected errors | Slowest 5% (worst shard) |', '|---|---|---|---|',
  ...rows.map((r) => `| ${r.users.toLocaleString()} | ${r.reqs.toLocaleString()} | ${(r.errorRate * 100).toFixed(2)}% | ${Math.round(r.p95)} ms |`),
  '', '| Call | Slowest 5% (worst shard) |', '|---|---|',
  ...[...new Set(shards.flatMap((s) => Object.keys(s.metrics || {}).filter((k) => k.startsWith('http_req_duration{name:'))))]
    .map((k) => [k.slice(23, -1), Math.max(...shards.map((s) => (s.metrics[k] || {})['p(95)'] || 0))])
    .sort((a, b) => b[1] - a[1]).map(([n, v]) => `| ${n} | ${Math.round(v)} ms |`),
  '', `Shards reporting: ${shards.length}`].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
