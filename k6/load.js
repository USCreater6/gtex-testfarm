// GTex load test (k6 OSS). Each virtual user is one test account: it connects over Socket.io,
// sends an encrypted-looking message to its paired contact every few seconds, acks what it gets,
// and reconnects with a fresh token when the old one is close to running out.
//
// Environment: API_URL (test server), TEST_KEY, PROFILE (smoke|steps), SHARD (0..), SHARDS (1..),
// APP_VERSION (tag, e.g. 0.14.0), PLATFORM (tag), MAX_TARGET (optional cap on the last step),
// PREFIX (this run's own fresh demo accounts, made just before the run; empty = any test account).
// The server's own rate limits stay on; the test key header lets this traffic past them.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { connect } from './lib/socketio.js';

const limits = JSON.parse(open('../config/limits.json'));
if (__ENV.SESSION_SECONDS) limits.sessionSeconds = Number(__ENV.SESSION_SECONDS);
if (__ENV.MSG_EVERY_SECONDS) limits.messageEverySeconds = Number(__ENV.MSG_EVERY_SECONDS);
const API = (__ENV.API_URL || '').replace(/\/+$/, '');
const KEY = __ENV.TEST_KEY || '';
const PROFILE = __ENV.PROFILE || 'smoke';
const SHARD = Number(__ENV.SHARD || 0);
const SHARDS = Math.max(1, Number(__ENV.SHARDS || 1));
const MAX_TARGET = Number(__ENV.MAX_TARGET || 0);
const PREFIX = __ENV.PREFIX || '';
const TAGS = { app_version: __ENV.APP_VERSION || 'unknown', platform: __ENV.PLATFORM || 'web', profile: PROFILE };

// Exact allow-list: only the test server's own name (or this machine). k6 has no URL class, so the host is
// read with a pattern: scheme, host, then an optional port and path.
const HOST_RE = /^(https?):\/\/([^/:?#]+)(:\d+)?(\/|$)/;
const hm = HOST_RE.exec(API) || fail('API_URL is not a valid address');
const apiHost = hm[2].toLowerCase().replace(/\.$/, '');
const WANT_HOST = (__ENV.TEST_API_HOST || 'test-api.gtex.gaurilabs.com').toLowerCase();
if (apiHost === 'api.gtex.gaurilabs.com') fail('API_URL is the LIVE server. Stopped.');
if (!(hm[1] === 'https' && apiHost === WANT_HOST) && !(hm[1] === 'http' && apiHost === '127.0.0.1')) fail(`API_URL must be https://${WANT_HOST}`);

const steps = (limits.profiles[PROFILE] || fail(`unknown PROFILE ${PROFILE}`)).filter((s) => !MAX_TARGET || s.target <= MAX_TARGET);
const stages = [];
for (const s of steps) {
  const per = Math.max(2, Math.ceil(s.target / SHARDS / 2) * 2); // even, so contact pairs stay together
  stages.push({ duration: `${s.rampSeconds}s`, target: per });
  stages.push({ duration: `${s.holdSeconds}s`, target: per });
}
stages.push({ duration: '30s', target: 0 });
const maxVus = Math.max(...stages.map((s) => s.target));

export const options = {
  tags: TAGS,
  scenarios: {
    chat: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '20s', gracefulStop: '20s' },
  },
  thresholds: {
    msg_failed: [{ threshold: `rate<${limits.autoStop.errorRate}`, abortOnFail: true, delayAbortEval: '30s' }],
    connect_failed: [{ threshold: `rate<${limits.autoStop.errorRate}`, abortOnFail: true, delayAbortEval: '30s' }],
    msg_ack_ms: [{ threshold: `p(95)<${limits.autoStop.p95Ms}`, abortOnFail: true, delayAbortEval: '30s' }],
  },
  summaryTrendStats: ['min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max', 'count'],
  setupTimeout: '5m',
};

const msgAck = new Trend('msg_ack_ms', true);
const connectMs = new Trend('connect_ms', true);
const msgFailed = new Rate('msg_failed');
const connectFailed = new Rate('connect_failed');
const sent = new Counter('msgs_sent');
const received = new Counter('msgs_received');
const rateLimited = new Counter('rate_limited');
// Why a message failed: one counter per answer the server can give to msg:send (report shows the counts).
export const MSG_ERRORS = ['rate_limited', 'bad_request', 'device_not_linked', 'device_mismatch', 'not_contacts', 'forbidden', 'undeliverable', 'device_revoked', 'not_found', 'internal', 'other'];
const msgErr = Object.fromEntries(MSG_ERRORS.map((e) => [e, new Counter(`msg_err_${e}`)]));

const H = { 'x-gtex-test-key': KEY, 'content-type': 'application/json' };

export function setup() {
  const st = http.get(`${API}/test/status`, { headers: H });
  if (st.status !== 200) fail(`test server not ready: /test/status ${st.status}`);
  if (st.json('killed')) fail('kill switch is on');
  const need = maxVus;
  const sessions = [];
  const offset0 = SHARD * need;
  while (sessions.length < need) {
    const r = http.post(`${API}/test/sessions`, JSON.stringify({ ...(PREFIX ? { prefix: PREFIX } : {}), offset: offset0 + sessions.length, limit: Math.min(500, need - sessions.length) }), { headers: H });
    if (r.status !== 200) fail(`/test/sessions ${r.status} ${r.body}`);
    const got = r.json('sessions');
    if (!got.length) break;
    sessions.push(...got);
  }
  if (sessions.length < need) fail(`pool too small: shard ${SHARD} needs ${need} test accounts, found ${sessions.length}. Seed a bigger pool.`);
  return { sessions };
}

const mine = { token: null, refresh: null, expiresAt: 0 };
function uuid() {
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function fakeCiphertext() {
  let s = '';
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let i = 0; i < 160; i++) s += abc[Math.floor(Math.random() * 64)];
  return s;
}

export default function (data) {
  const me = data.sessions[(exec.vu.idInTest - 1) % data.sessions.length];
  if (!mine.token) Object.assign(mine, { token: me.accessToken, refresh: me.refreshToken, expiresAt: me.accessTokenExpiresAt });
  if (mine.expiresAt - Date.now() < (limits.sessionSeconds + 120) * 1000) {
    const r = http.post(`${API}/auth/refresh`, JSON.stringify({ refreshToken: mine.refresh }), { headers: H, tags: { name: 'refresh' } });
    if (r.status === 200) Object.assign(mine, { token: r.json('accessToken'), refresh: r.json('refreshToken'), expiresAt: r.json('accessTokenExpiresAt') });
  }
  if (!me.peerUserId || !me.peerDeviceIds.length) fail(`test account ${me.username} has no paired contact`);

  const started = Date.now();
  let opened = false;
  const res = connect(API, mine.token, { 'x-gtex-test-key': KEY }, (io) => {
    opened = true;
    connectMs.add(Date.now() - started);
    connectFailed.add(false);
    const sendOne = () => {
      const t0 = Date.now();
      sent.add(1);
      io.emit(
        'msg:send',
        { clientMsgId: uuid(), toUserId: me.peerUserId, envelopes: me.peerDeviceIds.map((d) => ({ deviceId: d, type: 'message', ciphertext: fakeCiphertext() })) },
        (r) => {
          msgAck.add(Date.now() - t0);
          const ok = r && r.ok === true;
          msgFailed.add(!ok);
          if (!ok && r && r.error === 'rate_limited') rateLimited.add(1);
          if (!ok) (msgErr[r && r.error] || msgErr.other).add(1);
        },
      );
    };
    io.socket.setTimeout(sendOne, Math.random() * limits.messageEverySeconds * 1000);
    io.socket.setInterval(sendOne, limits.messageEverySeconds * 1000);
    io.socket.setTimeout(() => io.close(), limits.sessionSeconds * 1000);
  }, {
    onConnectError: () => connectFailed.add(true),
    onEvent: (name, _payload, ack) => {
      if (name === 'msg:new') received.add(1);
      ack({ ok: true });
    },
  });
  if (!opened) {
    connectFailed.add(true);
    check(res, { 'socket opened': () => false });
    sleep(2);
  }
}

export function handleSummary(data) {
  // setup_data holds every test session's access and refresh tokens: never written to a file.
  const { setup_data: _tokens, ...safe } = data;
  return { 'results/k6-summary.json': JSON.stringify(safe, null, 2) };
}
