// GET /api/live?label=<device>: the newest screenshot of one device (devices/live/<label>.png in R2).
import { guard, r2Get, fail } from '../lib/common.js';

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const label = String(req.query.label ?? '');
  if (!/^[a-z0-9-]{1,60}$/.test(label)) return res.status(400).end();
  try {
    const png = await r2Get(`devices/live/${label}.png`);
    if (!png) return res.status(404).end();
    res.setHeader('content-type', 'image/png');
    res.setHeader('cache-control', 'no-store');
    res.end(png);
  } catch (e) {
    fail(res, e);
  }
}
