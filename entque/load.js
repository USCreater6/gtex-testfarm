// EntQue step-up load test (k6 OSS), run from the GTex farm's free GitHub machines.
// Separate from the GTex tests: it never calls a GTex server and uses none of GTex's accounts.
// Plan picked Dec 22 (option C): EntQue's live Supabase on its free plan, users stepped up
// 100 → 250 → 500 → 750 → 1k → 1.5k → 2.5k → 5k → 10k → 20k → 35k → 50k (split across shards) until it slows; it stops itself when
// more than 2% of requests fail or the slowest 5% take over 3 s. No video is downloaded.
// Each shard makes 5 guest test accounts (marked loadtest=farm<run>) and deletes them at the end.
// Env: SUPABASE_URL, SUPABASE_ANON_KEY, SHARD, SHARDS, MAX_USERS, RUN_ID.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Rate } from 'k6/metrics';
import exec from 'k6/execution';

const URL_ = (__ENV.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = __ENV.SUPABASE_ANON_KEY || '';
if (URL_ !== 'https://saxfotgynzlxexypzyzc.supabase.co' && !/^http:\/\/127\.0\.0\.1:\d+$/.test(URL_)) fail('SUPABASE_URL is not the EntQue project. Stopped.');
if (!KEY) fail('SUPABASE_ANON_KEY missing');
const SHARD = Number(__ENV.SHARD || 0);
const SHARDS = Math.max(1, Number(__ENV.SHARDS || 1));
const MAX_USERS = Math.min(50000, Number(__ENV.MAX_USERS || 50000));
const RUN_ID = __ENV.RUN_ID || 'local';
const ACCOUNTS = 5;

// fine steps first: the Dec 22 run slowed by 1,000 users, so this finds the exact point
const STEPS = [100, 250, 500, 750, 1000, 1500, 2500, 5000, 10000, 20000, 35000, 50000].filter((t) => t <= MAX_USERS);
const START_AT = Number(__ENV.START_AT || 0);   // unix seconds: every shard starts its steps together
const RAMP = Number(__ENV.RAMP_SECONDS || 60), HOLD = Number(__ENV.HOLD_SECONDS || 120);
const stages = [];
for (const t of STEPS) {
  const per = Math.max(1, Math.ceil(t / SHARDS));
  stages.push({ duration: `${RAMP}s`, target: per }, { duration: `${HOLD}s`, target: per });
}
stages.push({ duration: '20s', target: 0 });
// which step a moment of the run belongs to (ramp + hold of step i)
const stepAt = (ms) => Math.min(STEPS.length - 1, Math.floor(ms / 1000 / (RAMP + HOLD)));

const NAMES = ['config', 'profile', 'home rows', 'series list', 'banners', 'wallet', 'check-in status', 'ad status',
  'episode access', 'playback link'];
const stepThresholds = {};
NAMES.forEach((n) => { stepThresholds[`http_req_duration{name:${n}}`] = ['p(95)<100000']; });
STEPS.forEach((t, i) => {
  stepThresholds[`http_req_duration{step:${i}}`] = ['p(95)<100000'];   // report lines only
  stepThresholds[`unexpected_errors{step:${i}}`] = ['rate<1'];
  stepThresholds[`http_reqs{step:${i}}`] = ['count>=0'];
});

export const options = {
  scenarios: { viewers: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '10s', gracefulStop: '10s' } },
  thresholds: {
    unexpected_errors: [{ threshold: 'rate<0.02', abortOnFail: true, delayAbortEval: '30s' }],
    http_req_duration: [{ threshold: 'p(95)<3000', abortOnFail: true, delayAbortEval: '30s' }],
    ...stepThresholds,
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
  setupTimeout: '3m', teardownTimeout: '3m',
  discardResponseBodies: false,
};

const unexpected = new Rate('unexpected_errors');
// the user's token when signed in; the public key alone otherwise (works for both old JWT keys and new sb_publishable keys)
const hdr = (token) => (token ? { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
                              : { apikey: KEY, 'Content-Type': 'application/json' });

function call(name, method, path, token, body, okStatuses = [200, 201, 204]) {
  const step = String(stepAt(Date.now() - exec.scenario.startTime));
  const params = { headers: hdr(token),
    tags: { name, step }, responseCallback: http.expectedStatuses(...okStatuses), timeout: '30s' };
  const res = http.request(method, `${URL_}${path}`, body === undefined ? null : JSON.stringify(body), params);
  unexpected.add(!okStatuses.includes(res.status), { name, step });
  return res;
}

function setupCall(method, path, token, body) {
  return http.request(method, `${URL_}${path}`, body === undefined ? null : JSON.stringify(body),
    { headers: hdr(token), timeout: '30s' });
}

export function setup() {
  if (START_AT) {
    const wait = START_AT - Date.now() / 1000;
    if (wait < -60) fail('This shard started too late to join the others. Stopped.');
    if (wait > 0) sleep(wait - 15 > 0 ? wait - 15 : 0);   // make accounts in the last 15 s before the shared start
  }
  const cfg = setupCall('GET', '/rest/v1/config?select=value&key=eq.terms_version');
  if (cfg.status !== 200) fail(`config ${cfg.status}`);
  const terms = cfg.json()[0].value;
  const accounts = [];
  for (let i = 0; i < ACCOUNTS; i++) {
    const r = setupCall('POST', '/auth/v1/signup', null, { data: { loadtest: `farm${RUN_ID}` } });
    if (r.status !== 200) { console.error(`guest sign-up ${r.status}: ${String(r.body).slice(0, 200)}`); continue; }
    const token = r.json('access_token');
    setupCall('POST', '/rest/v1/rpc/complete_onboarding', token, { p_dob: '1990-01-01', p_terms_version: terms, p_language: 'en' });
    accounts.push(token);
    sleep(1);
  }
  if (!accounts.length) fail('No test account could be made on this shard.');
  if (START_AT) { const w = START_AT - Date.now() / 1000; if (w > 0) sleep(w); }
  console.log(`shard ${SHARD}: made ${accounts.length} test accounts, steps ${STEPS.join(' → ')} split over ${SHARDS} shards`);
  return { accounts };
}

export default function (data) {
  const token = data.accounts[(exec.vu.idInTest - 1) % data.accounts.length];
  const epId = '00000000-0000-4000-8000-000000000000';   // no episodes are published yet: the app's not-found path
  call('config', 'GET', '/rest/v1/config?select=key,value', token);
  call('profile', 'GET', '/rest/v1/profiles?select=id,display_name,age_ok,language,referral_code,vip_until,banned', token);
  call('home rows', 'GET', '/rest/v1/home_rows?select=id,title,title_hi,series_ids,sort&active=eq.true&order=sort', token);
  const series = call('series list', 'GET', '/rest/v1/series?select=*&order=sort', token);
  call('banners', 'GET', '/rest/v1/banners?select=id,series_id,image_url,headline&active=eq.true&order=sort', token);
  call('wallet', 'POST', '/rest/v1/rpc/wallet_summary', token, {});
  call('check-in status', 'POST', '/rest/v1/rpc/checkin_status', token, {});
  call('ad status', 'POST', '/rest/v1/rpc/ad_status', token, {});
  call('episode access', 'POST', '/rest/v1/rpc/episode_access', token, { p_episode: epId }, [200, 400]);
  call('playback link', 'POST', '/functions/v1/playback', token, { episode_id: epId }, [200, 400, 403, 409]);
  check(series, { 'catalogue loads': (r) => r.status === 200 });
  sleep(3 + Math.random() * 4);
}

export function teardown(data) {
  let deleted = 0;
  for (const token of data.accounts) {
    const r = setupCall('POST', '/rest/v1/rpc/delete_my_account', token, {});
    if (r.status === 200 || r.status === 204) deleted++;
  }
  console.log(`shard ${SHARD}: deleted ${deleted} of ${data.accounts.length} test accounts`);
}
