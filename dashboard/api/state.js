// GET /api/state: everything the overview needs, in one call. Each part fails on its own.
import { DescribeInstancesCommand } from '@aws-sdk/client-ec2';
import { guard, testApi, health, github, r2Json, ec2, inQuietTime, fail } from '../lib/common.js';

const safe = (p) => p.then((v) => v, (e) => ({ error: String(e?.message ?? e).slice(0, 160) }));

async function server() {
  const out = await ec2().send(new DescribeInstancesCommand({ Filters: [{ Name: 'tag:gtex-role', Values: ['test'] }] }));
  const i = out.Reservations?.[0]?.Instances?.[0];
  return i ? { id: i.InstanceId, state: i.State?.Name, type: i.InstanceType, ip: i.PublicIpAddress ?? null } : { state: 'missing' };
}

async function active() {
  const repo = process.env.FARM_REPO;
  const r = await github(`/repos/${repo}/actions/runs?per_page=15`);
  return r.workflow_runs
    .filter((w) => w.status !== 'completed')
    .map((w) => ({ id: w.id, name: w.name, status: w.status, started: w.run_started_at, url: w.html_url }));
}

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const up = await health();
    const [status, metrics, ec2State, runs, queued, limitsJson, running] = await Promise.all([
      up ? safe(testApi('/test/status')) : null,
      up ? safe(testApi('/test/metrics')) : null,
      safe(server()),
      safe(r2Json('runs/index.json', [])),
      safe(r2Json('queue/heavy.json', null)),
      safe(r2Json('state/limits-cache.json', null)),
      safe(active()),
    ]);
    const q = limitsJson?.quietTime ?? { from: '02:00', to: '05:00', timeZone: 'Asia/Kolkata' };
    res.setHeader('cache-control', 'no-store');
    res.json({ up, status, metrics, server: ec2State, runs: Array.isArray(runs) ? runs.slice(0, 50) : runs, queued, running, quiet: { ...q, now: inQuietTime(q) } });
  } catch (e) {
    fail(res, e);
  }
}
