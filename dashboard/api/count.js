// GET /api/count: the one public number, with no key needed: how many demo accounts the farm has tested
// in all, and whether the 20,000 goal is reached. It reads state/summary.json and returns only numbers
// and times (no names, no keys, no server details), so a daily check can read it to send the alert.
import { r2Json } from '../lib/common.js';

export default async function handler(req, res) {
  res.setHeader('cache-control', 'public, max-age=60');
  try {
    const s = (await r2Json('state/summary.json', null)) ?? {};
    const tested = Number.isInteger(s.testedTotal) ? s.testedTotal : 0;
    const goal = Number.isInteger(s.goal) ? s.goal : 20000;
    res.status(200).json({
      demoAccountsTested: tested,
      goal,
      reached: tested >= goal,
      reachedAt: typeof s.goalReachedAt === 'string' ? s.goalReachedAt : null,
      testRunningNow: Array.isArray(s.running) && s.running.length > 0,
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : null,
    });
  } catch {
    res.status(503).json({ error: 'not available' });
  }
}
