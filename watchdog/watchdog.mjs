// Watchdog: runs next to k6 during a test. Every 5 s it reads the TEST server's /test/metrics and
// k6's own status, writes results/timeline.json, and stops k6 (through k6's local REST API) when:
//   - CPU, memory or event-loop delay stays over the limit for graceSeconds,
//   - the kill switch was turned on (dashboard),
//   - a heavy run reaches the end of quiet time,
//   - the server stops answering for 30 s.
// Environment: API_URL, TEST_KEY, K6_API (default http://127.0.0.1:6565), HEAVY=1 for heavy runs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inQuietTime } from '../scripts/quiet-time.mjs';

const limits = JSON.parse(readFileSync(new URL('../config/limits.json', import.meta.url)));
const API = (process.env.API_URL || '').replace(/\/+$/, '');
const KEY = process.env.TEST_KEY || '';
// The test key goes only to the test server's own name (or this machine): exact allow-list.
{
  const u = new URL(API || 'https://invalid.local');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const want = (process.env.TEST_API_HOST || 'test-api.gtex.gaurilabs.com').toLowerCase();
  if (!(u.protocol === 'https:' && host === want) && !(u.protocol === 'http:' && host === '127.0.0.1')) {
    console.error(`watchdog: API_URL must be https://${want}`);
    process.exit(1);
  }
}
const K6 = process.env.K6_API || 'http://127.0.0.1:6565';
const HEAVY = process.env.HEAVY === '1';
const OUT = new URL('../results/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const timeline = [];
let stopReason = null;
let over = { cpu: 0, mem: 0, loop: 0 };
let silentSince = null;
let k6Seen = false;
let k6GoneTicks = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, headers = {}) {
  const ctl = AbortSignal.timeout(4000);
  const r = await fetch(url, { headers, signal: ctl });
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
}
async function stopK6(reason) {
  if (stopReason) return;
  stopReason = reason;
  console.log(`watchdog: STOP - ${reason}`);
  await fetch(`${K6}/v1/status`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: { type: 'status', id: 'default', attributes: { stopped: true } } }),
  }).catch(() => undefined);
}
function save() {
  writeFileSync(new URL('timeline.json', OUT), JSON.stringify({ limits: limits.autoStop, stopReason, samples: timeline }, null, 1));
}

const tickMs = 5000;
const graceTicks = Math.max(1, Math.round((limits.autoStop.graceSeconds * 1000) / tickMs));
for (;;) {
  const t = Date.now();
  let vus = null;
  try {
    const s = await getJson(`${K6}/v1/status`);
    vus = s.data.attributes.vus;
    k6Seen = true;
    k6GoneTicks = 0;
  } catch {
    if (k6Seen && ++k6GoneTicks >= 3) break; // k6 finished
    if (!k6Seen && timeline.length > 120) break; // k6 never started (10 min)
  }
  let m = null;
  try {
    m = await getJson(`${API}/test/metrics`, { 'x-gtex-test-key': KEY });
    silentSince = null;
  } catch {
    silentSince ??= t;
    if (k6Seen && t - silentSince > 30_000) await stopK6('server stopped answering for 30 s');
  }
  timeline.push({ t, vus, ...(m ? { cpu: m.cpuPercent, mem: m.memPercent, loopP99: m.eventLoopP99Ms, conns: m.connections, pgWaiting: m.pg.waiting, pgTotal: m.pg.total, redisBytes: m.redisBytes, killed: m.killed } : { down: true }) });
  if (m && k6Seen) {
    over.cpu = m.cpuPercent > limits.autoStop.cpuPercent ? over.cpu + 1 : 0;
    over.mem = m.memPercent > limits.autoStop.memPercent ? over.mem + 1 : 0;
    over.loop = m.eventLoopP99Ms > limits.autoStop.eventLoopP99Ms ? over.loop + 1 : 0;
    if (m.killed) await stopK6('kill switch turned on');
    else if (over.cpu >= graceTicks) await stopK6(`CPU over ${limits.autoStop.cpuPercent}% (${m.cpuPercent}%) at ${vus} users`);
    else if (over.mem >= graceTicks) await stopK6(`memory over ${limits.autoStop.memPercent}% (${m.memPercent}%) at ${vus} users`);
    else if (over.loop >= graceTicks) await stopK6(`server delay over ${limits.autoStop.eventLoopP99Ms} ms (${m.eventLoopP99Ms} ms) at ${vus} users`);
  }
  if (HEAVY && k6Seen && !inQuietTime(limits.quietTime)) await stopK6('quiet time ended');
  save();
  await sleep(Math.max(0, tickMs - (Date.now() - t)));
}
save();
console.log(`watchdog: done. ${timeline.length} samples. ${stopReason ? 'Stopped: ' + stopReason : 'No auto-stop.'}`);
