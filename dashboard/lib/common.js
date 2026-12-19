// Shared helpers for the dashboard's server functions (Vercel). Secrets only come from Vercel
// environment variables; nothing secret is sent to the browser.
//
// Vercel environment variables (Settings → Environment Variables):
//   DASHBOARD_KEY            your own passcode for this dashboard (second lock after Vercel sign-in)
//   TEST_API_URL, TEST_KEY   the test server and its test key (never the live server)
//   GITHUB_TOKEN             fine-grained token, farm repo only: Actions read/write + Contents read/write
//   GM1_TOKEN                fine-grained token, GM1 only: Actions read/write (starts the seed workflow)
//   FARM_REPO                e.g. YourName/gtex-testfarm
//   GM1_REPO                 e.g. USCreater6/GM1
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   Cloudflare R2 key for bucket gtex-testfarm
//   DASH_AWS_ACCESS_KEY_ID, DASH_AWS_SECRET_ACCESS_KEY      AWS IAM user with testfarm-dashboard-policy.json
import { createHash, timingSafeEqual } from 'node:crypto';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { EC2Client, DescribeInstancesCommand } from '@aws-sdk/client-ec2';
import { lookup } from 'node:dns/promises';

export const BUCKET = 'gtex-testfarm';
const LIVE_HOST = 'api.gtex.gaurilabs.com';
/** The only address the test key may ever be sent to (set TEST_API_HOST to change it). */
const TEST_HOST = (process.env.TEST_API_HOST ?? 'test-api.gtex.gaurilabs.com').toLowerCase();

const h = (s) => createHash('sha256').update(String(s)).digest();

export function guard(req, res) {
  const want = process.env.DASHBOARD_KEY ?? '';
  const got = req.headers['x-dash-key'] ?? '';
  if (want.length < 12 || !timingSafeEqual(h(want), h(got))) {
    res.status(401).json({ error: 'locked' });
    return false;
  }
  return true;
}

export function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}

function testBase() {
  const u = new URL(process.env.TEST_API_URL ?? 'https://invalid.local');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host === LIVE_HOST) throw new Error('TEST_API_URL points at the live server');
  // An exact allow-list: no IP addresses, trailing dots or other names that could reach the live server.
  if (host !== TEST_HOST) throw new Error('TEST_API_URL is not the test server address');
  if (u.protocol !== 'https:') throw new Error('TEST_API_URL must be https');
  return u.origin;
}

let pinned = { at: 0, ok: false };
/**
 * The test server gets a new public IP every start, and AWS hands the old one to someone else. Before the
 * test key leaves this function, the name must point at the running test server's own address.
 */
async function addressIsOurs() {
  if (Date.now() - pinned.at < 30_000) return pinned.ok;
  let ok = false;
  try {
    const out = await ec2().send(
      new DescribeInstancesCommand({ Filters: [{ Name: 'tag:gtex-role', Values: ['test'] }, { Name: 'instance-state-name', Values: ['running'] }] }),
    );
    const ip = out.Reservations?.[0]?.Instances?.[0]?.PublicIpAddress;
    const got = await lookup(new URL(testBase()).hostname, { all: true });
    ok = Boolean(ip) && got.some((a) => a.address === ip);
  } catch {
    ok = false;
  }
  pinned = { at: Date.now(), ok };
  return ok;
}

export async function testApi(path, payload) {
  if (!(await addressIsOurs())) throw new Error('The test server address does not point at the running test server yet');
  const r = await fetch(testBase() + path, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-gtex-test-key': process.env.TEST_KEY ?? '' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path} ${r.status} ${text.slice(0, 120)}`);
  return text ? JSON.parse(text) : {};
}

export async function health() {
  try {
    const r = await fetch(testBase() + '/health', { signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

// Two tokens, so the dashboard can never change GM1 code: GM1_TOKEN only starts the GM1 seed workflow.
function tokenFor(path) {
  const gm1 = (process.env.GM1_REPO ?? '').toLowerCase();
  return gm1 && path.toLowerCase().startsWith(`/repos/${gm1}/`) ? process.env.GM1_TOKEN : process.env.GITHUB_TOKEN;
}

export async function github(path, init = {}) {
  const r = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${tokenFor(path) ?? ''}`,
      'x-github-api-version': '2022-11-28',
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`GitHub ${r.status} ${text.slice(0, 160)}`);
  return text ? JSON.parse(text) : {};
}

export const dispatch = (repo, workflow, inputs) =>
  github(`/repos/${repo}/actions/workflows/${workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main', inputs }) });

let s3;
export function r2() {
  s3 ??= new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '', secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '' },
  });
  return s3;
}

export async function r2Get(key) {
  try {
    const o = await r2().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return Buffer.from(await o.Body.transformToByteArray());
  } catch (e) {
    if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

export async function r2Json(key, fallback = null) {
  const b = await r2Get(key);
  const t = b ? b.toString('utf8').trim() : '';
  return t ? JSON.parse(t) : fallback;
}

export const r2Put = (key, data, type = 'application/json') =>
  r2().send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: typeof data === 'string' ? data : JSON.stringify(data), ContentType: type }));

let ec2c;
export function ec2() {
  ec2c ??= new EC2Client({
    region: 'ap-south-1',
    credentials: { accessKeyId: process.env.DASH_AWS_ACCESS_KEY_ID ?? '', secretAccessKey: process.env.DASH_AWS_SECRET_ACCESS_KEY ?? '' },
  });
  return ec2c;
}

/** Same rule as scripts/quiet-time.mjs: is India time inside the quiet window? */
export function inQuietTime(q) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: q.timeZone ?? 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const now = Number(parts.find((p) => p.type === 'hour').value) * 60 + Number(parts.find((p) => p.type === 'minute').value);
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const a = m(q.from);
  const b = m(q.to);
  return a <= b ? now >= a && now < b : now >= a || now < b;
}

export async function limits() {
  const repo = process.env.FARM_REPO;
  const f = await github(`/repos/${repo}/contents/config/limits.json?ref=main`);
  return { sha: f.sha, json: JSON.parse(Buffer.from(f.content, 'base64').toString('utf8')) };
}

export function fail(res, e) {
  res.status(500).json({ error: String(e?.message ?? e).slice(0, 300) });
}
