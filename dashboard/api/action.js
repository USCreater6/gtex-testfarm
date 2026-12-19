// POST /api/action {do: ...}: every button on the dashboard.
//   kill {on}                 kill switch on the test server (drops all test users at once)
//   smoke                     start a smoke load run
//   heavy {shards, maxUsers}  start a heavy run now if it is quiet time, otherwise queue it for tonight
//   unqueue                   drop the queued heavy run
//   devices {count, web, android, iphone}
//   robo {physical}           Firebase Test Lab Robo
//   server {action: start|stop|reboot}   the test EC2 only (the AWS key can't touch anything else)
//   seed {count, appAccounts} make test accounts (GM1 workflow)
//   cleanup                   delete all test accounts with prefix tp
//   coupon {days}             a test-only Premium code
import { StartInstancesCommand, StopInstancesCommand, RebootInstancesCommand, DescribeInstancesCommand } from '@aws-sdk/client-ec2';
import { guard, body, testApi, dispatch, r2Put, r2Json, ec2, inQuietTime, fail } from '../lib/common.js';

const int = (v, lo, hi, d) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

async function testInstanceId() {
  const out = await ec2().send(new DescribeInstancesCommand({ Filters: [{ Name: 'tag:gtex-role', Values: ['test'] }] }));
  const id = out.Reservations?.[0]?.Instances?.[0]?.InstanceId;
  if (!id) throw new Error('No test server found (tag gtex-role=test)');
  return id;
}

/** True once the farm has tested its goal of demo accounts: then nothing may start the test server or a run. */
async function goalReached() {
  const s = (await r2Json('state/summary.json', null)) ?? {};
  return Number.isInteger(s.testedTotal) && s.testedTotal >= (Number.isInteger(s.goal) ? s.goal : 20000);
}
const STARTS = new Set(['smoke', 'heavy', 'devices', 'robo', 'seed']);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!guard(req, res)) return;
  const b = body(req);
  const farm = process.env.FARM_REPO;
  try {
    if ((STARTS.has(b.do) || (b.do === 'server' && b.action !== 'stop')) && (await goalReached())) {
      return res.status(409).json({ error: 'The farm reached its demo-account goal and is stopped. Raise FARM_GOAL in the farm repo to turn it back on.' });
    }
    switch (b.do) {
      case 'kill':
        return res.json(await testApi('/test/kill', { on: Boolean(b.on) }));
      case 'smoke':
        await dispatch(farm, 'run.yml', { kind: 'smoke', reason: 'dashboard' });
        return res.json({ started: 'smoke' });
      case 'heavy': {
        const shards = String(int(b.shards, 1, 15, 8));
        const maxUsers = String(int(b.maxUsers, 0, 15000, 0));
        const q = (await r2Json('state/limits-cache.json', null))?.quietTime ?? { from: '02:00', to: '05:00', timeZone: 'Asia/Kolkata' };
        if (inQuietTime(q)) {
          await dispatch(farm, 'run.yml', { kind: 'heavy', shards, max_users: maxUsers, reason: 'dashboard' });
          return res.json({ started: 'heavy' });
        }
        await r2Put('queue/heavy.json', { shards, maxUsers, at: new Date().toISOString() });
        return res.json({ queued: true, startsAt: q.from });
      }
      case 'unqueue':
        await r2Put('queue/heavy.json', '');
        return res.json({ queued: false });
      case 'devices':
        await dispatch(farm, 'devices.yml', {
          count: String(int(b.count, 1, 20, 5)),
          web: String(b.web !== false),
          android: String(b.android !== false),
          iphone: String(b.iphone !== false),
          reason: 'dashboard',
        });
        return res.json({ started: 'devices' });
      case 'robo':
        await dispatch(farm, 'robo.yml', { physical: String(Boolean(b.physical)), reason: 'dashboard' });
        return res.json({ started: 'robo' });
      case 'server': {
        const id = await testInstanceId();
        const ids = { InstanceIds: [id] };
        if (b.action === 'start') await ec2().send(new StartInstancesCommand(ids));
        else if (b.action === 'stop') await ec2().send(new StopInstancesCommand(ids));
        else if (b.action === 'reboot') await ec2().send(new RebootInstancesCommand(ids));
        else return res.status(400).json({ error: 'unknown server action' });
        return res.json({ ok: true, id, action: b.action });
      }
      case 'seed':
        await dispatch(process.env.GM1_REPO, 'testfarm-seed.yml', {
          count: String(int(b.count, 2, 20000, 200) & ~1),
          prefix: 'tp',
          app_accounts: String(int(b.appAccounts, 2, 200, 40)),
        });
        return res.json({ started: 'seed' });
      case 'cleanup':
        return res.json(await testApi('/test/cleanup', { prefix: 'tp' }));
      case 'coupon':
        return res.json(await testApi('/test/coupon', { days: int(b.days, 1, 30, 7), maxUses: int(b.maxUses, 1, 100, 1) }));
      default:
        return res.status(400).json({ error: 'unknown action' });
    }
  } catch (e) {
    fail(res, e);
  }
}
