// Builds results/devices/summary.json from every device's result: the dashboard's device table and
// the feature pass/fail table read it. Playwright's JSON reports are turned into the same shape.
// Usage: node devices/lib/summary.mjs <results dir> <run id> <reason>
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir = 'results/devices', runId = String(Date.now()), reason = 'manual'] = process.argv.slice(2);
const limits = JSON.parse(readFileSync(new URL('../../config/limits.json', import.meta.url))).pass ?? {};

const walk = (d) =>
  existsSync(d) ? readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)])) : [];
const files = walk(dir);
const devices = [];

// Android / iPhone runners write result.json themselves.
for (const f of files.filter((x) => path.basename(x) === 'result.json')) {
  const r = JSON.parse(readFileSync(f, 'utf8'));
  const crashFile = path.join(path.dirname(f), 'crashes.json');
  const crashes = existsSync(crashFile) ? JSON.parse(readFileSync(crashFile, 'utf8')).length : (r.safariCrashes ?? 0);
  devices.push({ device: r.device, failed: Boolean(r.failed), crashes, steps: r.steps ?? [] });
}

// Web (Playwright) reports: one per job, named web-<label>.json.
for (const f of files.filter((x) => /web.*\.json$/.test(path.basename(x)) && path.basename(x) !== 'result.json')) {
  let rep;
  try {
    rep = JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    continue;
  }
  if (!rep.suites) continue;
  const label = path.basename(path.dirname(f));
  const steps = [];
  const visit = (s) => {
    for (const spec of s.specs ?? [])
      for (const t of spec.tests ?? []) {
        const res = t.results?.at(-1);
        const timings = Object.fromEntries((t.annotations ?? res?.annotations ?? []).filter((a) => a.type === 'timing').map((a) => a.description.split('=')).map(([k, v]) => [k, Number(v)]));
        steps.push({ name: spec.title, ok: t.status === 'expected' || t.status === 'skipped', skipped: t.status === 'skipped', ms: res?.duration ?? 0, timings, error: res?.error?.message?.slice(0, 300) });
      }
    for (const c of s.suites ?? []) visit(c);
  };
  rep.suites.forEach(visit);
  devices.push({ device: label, failed: steps.some((s) => !s.ok), crashes: 0, steps });
}

// Feature table: each step name across devices.
const features = new Map();
for (const d of devices)
  for (const s of d.steps) {
    const f = features.get(s.name) ?? { feature: s.name, pass: 0, fail: 0, devices: [] };
    s.ok ? f.pass++ : f.fail++;
    if (!s.ok) f.devices.push(d.device);
    features.set(s.name, f);
  }

const allTimings = devices.flatMap((d) => d.steps.flatMap((s) => Object.entries(s.timings ?? {})));
const worst = (k) => allTimings.filter(([n]) => n === k).reduce((m, [, v]) => Math.max(m, v), 0) || null;
const login = worst('login_ms');
const delivery = worst('delivery_ms');
const checks = [
  { check: 'Sign-in under 2 s', value: login, ok: login === null || login < (limits.loginMs ?? 2000) },
  { check: 'Message delivery under 1 s', value: delivery, ok: delivery === null || delivery < (limits.deliveryMs ?? 1000) },
  { check: 'No crashes', value: devices.reduce((a, d) => a + d.crashes, 0), ok: devices.every((d) => d.crashes === 0) },
];

const failed = devices.filter((d) => d.failed).length;
const summary = {
  runId,
  kind: 'devices',
  at: new Date().toISOString(),
  reason,
  result: failed === 0 && checks.every((c) => c.ok) ? 'pass' : 'fail',
  passed: devices.length - failed,
  failed,
  devices,
  features: [...features.values()],
  checks,
};
writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 1));
const md = [
  `## GTex device run: ${summary.result.toUpperCase()} (${summary.passed}/${devices.length} devices passed)`,
  '',
  '| Feature | Pass | Fail | Failed on |',
  '| --- | --- | --- | --- |',
  ...summary.features.map((f) => `| ${f.feature} | ${f.pass} | ${f.fail} | ${f.devices.join(', ')} |`),
  '',
  ...checks.map((c) => `- ${c.ok ? 'OK' : 'NOT OK'}: ${c.check} (${c.value ?? 'n/a'})`),
].join('\n');
writeFileSync(path.join(dir, 'summary.md'), md + '\n');
console.log(md);
