// Joins the per-shard reports of one run into results/report.json + report.md (what the dashboard reads).
// Each GitHub runner (shard) drives part of the users; all shards hit the same test server.
// Latency takes the worst shard (safe side); counts are added; server peaks take the highest.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../results/', import.meta.url);
const shardDir = new URL('shards/', root);
const shards = existsSync(shardDir)
  ? readdirSync(shardDir)
      .map((d) => new URL(`${d}/report.json`, shardDir))
      .filter((f) => existsSync(f))
      .map((f) => JSON.parse(readFileSync(f)))
  : [];
if (shards.length === 0) {
  console.error('No shard reports found');
  process.exit(1);
}

const sum = (f) => shards.reduce((a, s) => a + (f(s) ?? 0), 0);
const max = (f) => shards.reduce((a, s) => Math.max(a, f(s) ?? 0), 0);
const sent = sum((s) => s.messages.sent);
const weighted = (f) => (sent ? Math.round((shards.reduce((a, s) => a + (f(s) ?? 0) * s.messages.sent, 0) / sent) * 10) / 10 : 0);

const anyFail = shards.some((s) => s.result === 'fail');
const anyStopped = shards.some((s) => s.result === 'stopped');
const broke = shards.filter((s) => s.breakPoint);
const first = [...shards].filter((s) => s.breaksFirst).sort((a, b) => (a.timeline.find((t) => t.vus >= (a.breakPoint ?? Infinity))?.t ?? 0) - (b.timeline.find((t) => t.vus >= (b.breakPoint ?? Infinity))?.t ?? 0))[0];

// Users over time, added up across shards (5 s buckets).
const buckets = new Map();
for (const s of shards)
  for (const p of s.timeline) {
    const k = Math.round(p.t / 5) * 5;
    const b = buckets.get(k) ?? { t: k, vus: 0, cpu: 0, mem: 0, loop: 0, conns: 0 };
    b.vus += p.vus ?? 0;
    b.cpu = Math.max(b.cpu, p.cpu ?? 0);
    b.mem = Math.max(b.mem, p.mem ?? 0);
    b.loop = Math.max(b.loop, p.loop ?? 0);
    b.conns = Math.max(b.conns, p.conns ?? 0);
    buckets.set(k, b);
  }
const timeline = [...buckets.values()].sort((a, b) => a.t - b.t);

const base = shards[0];
const report = {
  ...base,
  at: new Date().toISOString(),
  shards: shards.length,
  result: anyFail ? 'fail' : anyStopped ? 'stopped' : 'pass',
  stopReason: shards.map((s) => s.stopReason).find(Boolean) ?? null,
  maxUsers: Math.max(timeline.reduce((m, t) => Math.max(m, t.vus), 0), max((s) => s.maxUsers)),
  breakPoint: broke.length ? sum((s) => s.breakPoint ?? s.maxUsers) : null,
  breaksFirst: first?.breaksFirst ?? null,
  messages: {
    sent,
    received: sum((s) => s.messages.received),
    rateLimited: sum((s) => s.messages.rateLimited),
    errors: shards.reduce((acc, s) => {
      for (const [e, n] of Object.entries(s.messages.errors ?? {})) acc[e] = (acc[e] ?? 0) + n;
      return acc;
    }, {}),
  },
  latencyMs: {
    p50: max((s) => s.latencyMs.p50),
    p95: max((s) => s.latencyMs.p95),
    p99: max((s) => s.latencyMs.p99),
    max: max((s) => s.latencyMs.max),
  },
  connectMs: { p50: max((s) => s.connectMs.p50), p95: max((s) => s.connectMs.p95) },
  errorRate: weighted((s) => s.errorRate),
  connectErrorRate: max((s) => s.connectErrorRate),
  server: {
    cpuPeak: max((s) => s.server.cpuPeak),
    memPeak: max((s) => s.server.memPeak),
    loopP99Peak: max((s) => s.server.loopP99Peak),
    connectionsPeak: max((s) => s.server.connectionsPeak),
    pgWaitingPeak: max((s) => s.server.pgWaitingPeak),
  },
  thresholdsCrossed: [...new Set(shards.flatMap((s) => s.thresholdsCrossed))],
  timeline,
};
writeFileSync(new URL('report.json', root), JSON.stringify(report, null, 1));

const fix = {
  CPU: 'Server CPU is the limit: move the test server to a bigger instance size, or run 2 server copies behind a load balancer.',
  Memory: 'Memory is the limit: a bigger instance size, or lower the Socket.io buffer per user.',
  'Server delay (event loop)': 'One CPU core is busy: run more server processes (Node cluster) on the same machine.',
  'Database connections (queries waiting)': 'Database pool is full: raise the pool size or add Redis caching for hot reads.',
  'Server stopped answering': 'The server stopped: check the crash log on the test server and its memory limit.',
};
const md = [
  `## GTex load test: ${report.result.toUpperCase()}`,
  '',
  `Profile **${report.profile}**, app **${report.appVersion}**, ${report.shards} runner(s), up to **${report.maxUsers}** users.`,
  report.stopReason ? `Stopped: ${report.stopReason}` : 'Not stopped.',
  report.breakPoint ? `Break point: about **${report.breakPoint}** users. Breaks first: **${report.breaksFirst}**.` : '',
  report.breaksFirst && fix[report.breaksFirst] ? `Suggested fix: ${fix[report.breaksFirst]}` : '',
  '',
  '| Measure | Value |',
  '| --- | --- |',
  `| Message delay p50 / p95 / p99 | ${report.latencyMs.p50} / ${report.latencyMs.p95} / ${report.latencyMs.p99} ms |`,
  `| Failed messages | ${report.errorRate}% |`,
  `| Failed connections | ${report.connectErrorRate}% |`,
  `| Messages sent / received | ${sent} / ${report.messages.received} |`,
  `| Server CPU / memory peak | ${report.server.cpuPeak}% / ${report.server.memPeak}% |`,
  `| Connections peak | ${report.server.connectionsPeak} |`,
  ...whyFailed(report.messages.errors),
].join('\n');
writeFileSync(new URL('report.md', root), md + '\n');
console.log(md);

function whyFailed(errors) {
  const list = Object.entries(errors ?? {}).sort((a, b) => b[1] - a[1]);
  return list.length ? ['', `Why messages failed: ${list.map(([e, n]) => `${e} ${n}`).join(', ')}`] : [];
}
