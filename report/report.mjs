// Builds results/report.json and results/report.md from the k6 summary and the watchdog timeline.
// report.json is what the dashboard reads (uploaded to R2 under runs/<run id>/).
// Environment: RUN_ID, PROFILE, APP_VERSION, PLATFORM, K6_EXIT (k6's exit code: 99 = a limit was crossed).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../results/', import.meta.url);
const read = (f) => (existsSync(new URL(f, dir)) ? JSON.parse(readFileSync(new URL(f, dir))) : null);
const limits = JSON.parse(readFileSync(new URL('../config/limits.json', import.meta.url)));
const k6 = read('k6-summary.json');
const tl = read('timeline.json') ?? { samples: [], stopReason: null };
const v = (name) => k6?.metrics?.[name]?.values ?? {};
const round = (x) => (typeof x === 'number' ? Math.round(x * 10) / 10 : null);

const ack = v('msg_ack_ms');
const sent = v('msgs_sent').count ?? 0;
const errorRate = v('msg_failed').rate ?? null;
const connectErr = v('connect_failed').rate ?? null;
const samples = tl.samples ?? [];
const peak = (key) => samples.reduce((m, s) => (typeof s[key] === 'number' && s[key] > m ? s[key] : m), 0);
const maxVus = peak('vus') || v('vus_max').max || 0;

// What broke first: the first limit crossed, in time order.
const firsts = [];
const firstOver = (key, lim, label) => {
  const s = samples.find((x) => typeof x[key] === 'number' && x[key] > lim);
  if (s) firsts.push({ t: s.t, what: label, vus: s.vus });
};
firstOver('cpu', limits.autoStop.cpuPercent, 'CPU');
firstOver('mem', limits.autoStop.memPercent, 'Memory');
firstOver('loopP99', limits.autoStop.eventLoopP99Ms, 'Server delay (event loop)');
firstOver('pgWaiting', 0, 'Database connections (queries waiting)');
const down = samples.find((x) => x.down);
if (down) firsts.push({ t: down.t, what: 'Server stopped answering', vus: down.vus });
const thresholdsCrossed = Object.entries(k6?.metrics ?? {}).flatMap(([name, m]) =>
  Object.entries(m.thresholds ?? {}).filter(([, r]) => r.ok === false).map(([rule]) => `${name} ${rule}`),
);
firsts.sort((a, b) => a.t - b.t);

const stopped = Boolean(tl.stopReason) || process.env.K6_EXIT === '99';
// A stop by hand (kill switch) or by the clock (quiet time over) is not the server breaking.
const manual = /kill switch|quiet time/.test(tl.stopReason ?? '');
const breakPoint = stopped && !manual ? (firsts[0]?.vus ?? samples.at(-1)?.vus ?? maxVus) : null;
const pass = !stopped && (ack['p(95)'] ?? Infinity) < limits.pass.p95Ms && (errorRate ?? 1) < limits.pass.errorRate;

const report = {
  runId: process.env.RUN_ID || String(Date.now()),
  at: new Date().toISOString(),
  profile: process.env.PROFILE || 'smoke',
  appVersion: process.env.APP_VERSION || 'unknown',
  platform: process.env.PLATFORM || 'web',
  result: pass ? 'pass' : manual ? 'stopped' : 'fail',
  stopReason: tl.stopReason ?? (process.env.K6_EXIT === '99' ? `limit crossed: ${thresholdsCrossed.join(', ')}` : null),
  maxUsers: maxVus,
  breakPoint,
  breaksFirst: manual ? null : (firsts[0]?.what ?? (thresholdsCrossed[0] ?? null)),
  messages: {
    sent,
    received: v('msgs_received').count ?? 0,
    rateLimited: v('rate_limited').count ?? 0,
    // Why messages failed: the server's answer to each failed send, counted.
    errors: Object.fromEntries(
      Object.entries(k6?.metrics ?? {})
        .filter(([name, m]) => name.startsWith('msg_err_') && (m.values?.count ?? 0) > 0)
        .map(([name, m]) => [name.slice(8), m.values.count]),
    ),
  },
  latencyMs: { p50: round(ack.med), p95: round(ack['p(95)']), p99: round(ack['p(99)']), max: round(ack.max) },
  connectMs: { p50: round(v('connect_ms').med), p95: round(v('connect_ms')['p(95)']) },
  errorRate: round((errorRate ?? 0) * 100),
  connectErrorRate: round((connectErr ?? 0) * 100),
  server: { cpuPeak: peak('cpu'), memPeak: peak('mem'), loopP99Peak: peak('loopP99'), connectionsPeak: peak('conns'), pgWaitingPeak: peak('pgWaiting') },
  limits: { autoStop: limits.autoStop, pass: limits.pass },
  thresholdsCrossed,
  timeline: samples.map((s) => ({ t: s.t, vus: s.vus, cpu: s.cpu, mem: s.mem, loop: s.loopP99, conns: s.conns })),
};
writeFileSync(new URL('report.json', dir), JSON.stringify(report, null, 1));

const md = [
  `## GTex load test: ${report.result.toUpperCase()}`,
  '',
  `Profile **${report.profile}**, app **${report.appVersion}** (${report.platform}), up to **${report.maxUsers}** users.`,
  report.stopReason ? `Stopped: ${report.stopReason}` : 'Not stopped.',
  report.breakPoint ? `Break point: about **${report.breakPoint}** users. Breaks first: **${report.breaksFirst}**.` : '',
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
writeFileSync(new URL('report.md', dir), md + '\n');
console.log(md);

function whyFailed(errors) {
  const list = Object.entries(errors ?? {}).sort((a, b) => b[1] - a[1]);
  return list.length ? ['', `Why messages failed: ${list.map(([e, n]) => `${e} ${n}`).join(', ')}`] : [];
}
