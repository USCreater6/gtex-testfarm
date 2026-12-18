// GET /api/report?id=<run id>&kind=load|devices: one run's full report from R2.
import { guard, r2Json, fail } from '../lib/common.js';

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const id = String(req.query.id ?? '');
  if (!/^\d{1,20}$/.test(id)) return res.status(400).json({ error: 'bad id' });
  try {
    const key = req.query.kind === 'devices' ? `devices/${id}/summary.json` : `runs/${id}/report.json`;
    const r = await r2Json(key);
    if (!r) return res.status(404).json({ error: 'not found' });
    res.setHeader('cache-control', 'private, max-age=60');
    res.json(r);
  } catch (e) {
    fail(res, e);
  }
}
