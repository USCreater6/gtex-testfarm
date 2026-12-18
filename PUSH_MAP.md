# PUSH MAP

## Public repo gtex-testfarm (root = GM1 `testfarm/`)

| Path in gtex-testfarm | What it does |
|---|---|
| `.github/workflows/run.yml` | Load run (smoke or heavy): checks, starts test server, k6 shards, report to R2 |
| `.github/workflows/devices.yml` | Phone/browser run: Android emulators, iPhone Simulator, Chrome desktop/mobile |
| `.github/workflows/robo.yml` | Firebase Test Lab Robo run (optional) |
| `.github/workflows/watch.yml` | Every 30 min: new web build / test APK / R2 APK → smoke + 5 devices; heavy only in quiet time |
| `config/limits.json` | Auto-stop limits, pass/fail limits, quiet time 02:00–05:00 IST |
| `k6/load.js`, `k6/lib/socketio.js` | Load script (sign-in, socket, messages) |
| `watchdog/watchdog.mjs` | Auto-stop: errors, p95, CPU, RAM, kill switch |
| `report/report.mjs`, `report/merge.mjs` | Per-runner report and merged run report |
| `scripts/quiet-time.mjs`, `scripts/run-index.mjs` | Quiet-time gate, run history list |
| `devices/lib/*` | Shared helpers, device plan (max 20, iPhone max 5), live screenshots, summary |
| `devices/web/*` | Playwright feature tests: sign-in, lock, chat, panic (test accounts only), premium |
| `devices/android/*` | Appium test on Android emulators |
| `devices/ios/simulator.sh` | iPhone Simulator Safari run |
| `dashboard/*` | Vercel dashboard (passcode, run buttons, kill switch, phone grid, history, limits) |
| `cloudphones/PHASE2.md` | Phase 2 cloud phones plan (not built) |

## GM1 (private, comes with the pull request)

| Path | What it does |
|---|---|
| `apps/server/src/lib/testmode.ts`, `apps/server/src/routes/testfarm.ts` | Test mode, test key routes, kill switch |
| `apps/server/drizzle/0009_*` + schema | `is_test` users, `test_only` coupons |
| `apps/server/scripts/testfarm-seed.ts` | Seeds test accounts on the test server |
| `deploy/aws/gtex-test-stack.yaml` | Separate test server stack |
| `deploy/aws/testfarm-dashboard-policy.json` | Limited AWS user for start/stop/reboot |
| `.github/workflows/testfarm-seed.yml` | Seed button |
| `.github/workflows/testfarm-build.yml` | Builds test web + test APK to R2 (off until `TESTFARM_ON` = true) |
