// Small client for the test server's /test routes. Used by every device test.
// Needs TEST_API_URL, TEST_KEY and TEST_PASSWORD from the farm repo's secrets.
const LIVE = 'api.gtex.gaurilabs.com';

export function env() {
  const api = (process.env.TEST_API_URL ?? '').replace(/\/$/, '');
  const key = process.env.TEST_KEY ?? '';
  const password = process.env.TEST_PASSWORD ?? '';
  if (!api || !key || !password) throw new Error('TEST_API_URL, TEST_KEY and TEST_PASSWORD are needed');
  const u = new URL(api);
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host === LIVE) throw new Error('Refusing to test against the live server');
  // Exact allow-list: the test key and password go only to the test server's own name (or this machine).
  const want = (process.env.TEST_API_HOST || 'test-api.gtex.gaurilabs.com').toLowerCase();
  if (!(u.protocol === 'https:' && host === want) && !(u.protocol === 'http:' && host === '127.0.0.1')) throw new Error(`TEST_API_URL must be https://${want}`);
  return { api, key, password, prefix: process.env.APP_PREFIX ?? 'tp' };
}

export async function testApi(path, body, token) {
  const { api, key } = env();
  // 20 phones start at the same moment, so a busy test server can answer 5xx once. Try 3 times.
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(api + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', 'x-gtex-test-key': key, ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      if (attempt < 3) { await new Promise((r) => setTimeout(r, attempt * 3000)); continue; }
      throw e;
    }
    const text = await res.text();
    if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, attempt * 3000)); continue; }
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(`${path} ${res.status} ${text.slice(0, 200)}`);
    return json;
  }
}

/** Plain API call as a test user (normal routes; the test key keeps rate limits from blocking the farm). */
export async function userApi(path, body, token, method) {
  const { api, key } = env();
  const res = await fetch(api + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    // No content-type without a body: the server refuses an empty JSON body (a DELETE has none).
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-gtex-test-key': key, authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : {} };
}

/**
 * The seeded app accounts (those that can sign in by password), in pairs: 0+1 are contacts, 2+3 are contacts...
 * Device slot N uses account N, so no two devices share an account.
 */
export async function appAccounts(count) {
  const { prefix } = env();
  // Ask only for what this device needs (each account has at most 5 devices), not 500 fresh tokens.
  const { sessions } = await testApi('/test/sessions', { prefix, offset: 0, limit: Math.min(500, count * 5 + 10) });
  const seen = new Map();
  for (const s of sessions) if (!seen.has(s.username)) seen.set(s.username, s);
  const list = [...seen.values()].slice(0, count);
  if (list.length < count) throw new Error(`Only ${list.length} seeded accounts with prefix ${prefix}; run the seed workflow first`);
  return list;
}

export async function accountExists(username) {
  const { sessions } = await testApi('/test/sessions', { prefix: username, offset: 0, limit: 5 });
  return sessions.some((s) => s.username === username);
}

/** Make a test-only Premium coupon and redeem it for this account. */
export async function makePremium(token, days = 3) {
  const { code } = await testApi('/test/coupon', { days, maxUses: 1 });
  const r = await userApi('/premium/redeem', { code }, token);
  if (r.status !== 200) throw new Error(`redeem ${r.status} ${JSON.stringify(r.body)}`);
  return code;
}
