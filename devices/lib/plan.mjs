// Turns "how many devices and which kinds" into the GitHub Actions matrix.
// GitHub free limits (public repo): 20 jobs at once, of which 5 macOS. So: at most 20 devices,
// at most 5 iPhone Simulators. Each device gets its own slot = its own test account pair.
// Usage: node lib/plan.mjs <count> <web:0|1> <android:0|1> <iphone:0|1>
const [count = '5', web = '1', android = '1', iphone = '1'] = process.argv.slice(2);
const MAX = 20;
const MAX_IPHONE = 5;
let n = Math.max(1, Math.min(MAX, Number(count) || 1));

const androids = [
  { api: 36, profile: 'pixel_7', size: 'normal' },
  { api: 36, profile: 'pixel_7_pro', size: 'large' },
  { api: 36, profile: 'Nexus 4', size: 'small' },
  { api: 34, profile: 'pixel_6', size: 'normal' },
  // The GTex APK is ARM-only. Only the API 34+ x86 emulators can run ARM apps, so older Androids are left out.
  { api: 35, profile: 'pixel_4', size: 'normal' },
];
const webs = ['chrome-desktop', 'chrome-mobile', 'iphone-safari'];
const kinds = [];
if (android === '1') kinds.push('android');
if (web === '1') kinds.push('web');
if (iphone === '1') kinds.push('iphone');
if (kinds.length === 0) kinds.push('web');

const include = [];
const used = { android: 0, web: 0, iphone: 0 };
for (let slot = 0; include.length < n; slot++) {
  const kind = kinds[slot % kinds.length];
  if (kind === 'iphone' && used.iphone >= MAX_IPHONE) {
    if (kinds.length === 1) break;
    kinds.splice(kinds.indexOf('iphone'), 1);
    slot--;
    continue;
  }
  const i = used[kind]++;
  if (kind === 'android') {
    const a = androids[i % androids.length];
    include.push({ slot: include.length, kind, label: `android-${a.api}-${a.size}-${i}`, api: a.api, profile: a.profile, runner: 'ubuntu-24.04' });
  } else if (kind === 'web') {
    const p = webs[i % webs.length];
    include.push({ slot: include.length, kind, label: `web-${p}-${i}`, project: p, runner: 'ubuntu-24.04' });
  } else {
    // GitHub's Apple-chip Mac pool is often busy, so every second iPhone uses the Intel Mac pool instead.
    include.push({ slot: include.length, kind, label: `iphone-sim-${i}`, model: 'iPhone 15', runner: i % 2 ? 'macos-15-intel' : 'macos-latest' });
  }
}
console.log(JSON.stringify({ include }));
