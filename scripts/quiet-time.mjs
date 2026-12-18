// Exits 0 inside the quiet time from config/limits.json (India time), 1 outside it.
// Usage: node scripts/quiet-time.mjs  (prints the window and the time now)
import { readFileSync } from 'node:fs';

export function minutesNow(timeZone, d = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
}
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function inQuietTime(q, d = new Date()) {
  const now = minutesNow(q.timeZone, d);
  const a = toMin(q.from);
  const b = toMin(q.to);
  return a <= b ? now >= a && now < b : now >= a || now < b;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const q = JSON.parse(readFileSync(new URL('../config/limits.json', import.meta.url))).quietTime;
  const ok = inQuietTime(q);
  console.log(`quiet time ${q.from}-${q.to} ${q.timeZone}: ${ok ? 'inside, heavy run allowed' : 'outside, heavy run not allowed now'}`);
  process.exit(ok ? 0 : 1);
}
