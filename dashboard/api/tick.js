// GET /api/tick: the backup timer. Vercel calls it once an hour (vercel.json "crons"), because GitHub
// often skips the farm's own 30-minute timer. It starts "Watch for new versions" when that has not run
// for 25 minutes, and on Sunday night (India time, inside quiet time) asks it to start the weekly heavy
// run if GitHub missed it. It needs no key: anyone calling it can at most start one check every 25 minutes,
// and the check itself starts nothing new unless there is a new version or it is Sunday's heavy run.
import { github, dispatch } from '../lib/common.js';

const GAP_MS = 25 * 60_000;

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  // When CRON_SECRET is set in Vercel, Vercel's timer sends it and every other caller is turned away.
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'locked' });
  const farm = process.env.FARM_REPO;
  if (!farm) return res.status(500).json({ error: 'FARM_REPO not set' });
  try {
    const r = await github(`/repos/${farm}/actions/workflows/watch.yml/runs?per_page=1`);
    const last = r.workflow_runs?.[0];
    const busy = last && last.status !== 'completed';
    if (busy || (last && Date.now() - Date.parse(last.created_at) < GAP_MS)) {
      return res.json({ started: false, why: busy ? 'a check is going on now' : 'checked less than 25 minutes ago' });
    }
    // Sunday 02:00–04:59 India time: let the check start the weekly heavy run if GitHub skipped it.
    const ist = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const day = ist.find((p) => p.type === 'weekday')?.value;
    const hour = Number(ist.find((p) => p.type === 'hour')?.value);
    const weekly = day === 'Sun' && hour >= 2 && hour < 5;
    await dispatch(farm, 'watch.yml', { weekly_heavy: String(weekly) });
    return res.json({ started: true, weeklyHeavy: weekly });
  } catch (e) {
    return res.status(502).json({ error: 'could not reach GitHub' });
  }
}
