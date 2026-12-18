// GET /api/limits: your limits (config/limits.json in the farm repo).
// PUT /api/limits {autoStop, pass, quietTime}: saves them back to the repo as a commit, so every
// later run uses them. Only these fields change, within safe ranges.
import { guard, body, github, limits, r2Put, fail } from '../lib/common.js';

const num = (v, lo, hi) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`value ${v} out of range ${lo}-${hi}`);
  return n;
};
const hhmm = (v) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) throw new Error(`time ${v} must be HH:MM`);
  return String(v);
};

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const cur = await limits();
    if (req.method === 'GET') {
      await r2Put('state/limits-cache.json', cur.json).catch(() => undefined);
      return res.json(cur.json);
    }
    if (req.method !== 'PUT') return res.status(405).end();
    const b = body(req);
    const j = cur.json;
    j.autoStop.errorRate = num(b.autoStop?.errorRate ?? j.autoStop.errorRate, 0.001, 0.5);
    j.autoStop.p95Ms = num(b.autoStop?.p95Ms ?? j.autoStop.p95Ms, 100, 60000);
    j.autoStop.cpuPercent = num(b.autoStop?.cpuPercent ?? j.autoStop.cpuPercent, 10, 100);
    j.autoStop.memPercent = num(b.autoStop?.memPercent ?? j.autoStop.memPercent, 10, 100);
    j.pass.p95Ms = num(b.pass?.p95Ms ?? j.pass.p95Ms, 50, 60000);
    j.quietTime.from = hhmm(b.quietTime?.from ?? j.quietTime.from);
    j.quietTime.to = hhmm(b.quietTime?.to ?? j.quietTime.to);
    const content = Buffer.from(JSON.stringify(j, null, 2) + '\n').toString('base64');
    await github(`/repos/${process.env.FARM_REPO}/contents/config/limits.json`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Dashboard: update test limits', content, sha: cur.sha, branch: 'main' }),
    });
    await r2Put('state/limits-cache.json', j);
    res.json(j);
  } catch (e) {
    fail(res, e);
  }
}
