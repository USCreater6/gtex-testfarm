# GTex test farm

Tests every new GTex version on a separate **test server**, with test accounts only, and shows the
results on one dashboard. The live server and real accounts are never used.

## What runs where

| Part | Lives in | Runs on |
| --- | --- | --- |
| Test mode in the server (test key, test accounts, kill switch, `/test/*` routes) | GM1 `apps/server` | the test server only |
| Test server (EC2 `gtex-test`, own Postgres + Redis) | GM1 `deploy/aws/gtex-test-stack.yaml` | AWS ap-south-1 |
| Test account seeding | GM1 `.github/workflows/testfarm-seed.yml` | GitHub Actions (GM1) |
| Test app builds (web + APK pointing at the test server) | GM1 `.github/workflows/testfarm-build.yml` | GitHub Actions (GM1) → R2 `gtex-testfarm/builds/` |
| Load runs (k6 + watchdog + report) | this folder → public repo `gtex-testfarm` | GitHub Actions (public, free) |
| Phone runs (Android emulators, Chrome, iPhone) | this folder → `gtex-testfarm` | GitHub Actions (public, free) |
| Dashboard | `dashboard/` | Vercel (Hobby), behind Vercel sign-in + your passcode |

## Safety, and where each rule is enforced

- **Test mode only on the test server.** The server turns test mode on only when `TEST_MODE=true`,
  a `TEST_KEY` of 32+ characters is set, and its own address is not `api.gtex.gaurilabs.com`
  (`apps/server/src/config.ts`). On the live server every `/test/*` route answers 404.
- **Test accounts are marked** `is_test` and never count in user numbers, admin stats, Premium
  counts or invites (`apps/server/src/services/premium.ts`, `routes/testfarm.ts`).
- **Payments in test mode only.** Premium for test accounts comes from test-only coupons, which real
  accounts can't use (tested in `apps/server/test/testfarm.test.ts`).
- **Panic test can't wipe a real account.** The panic PIN only erases the browser's own data and
  makes no server call. `devices/web/tests/panic.spec.mjs` proves it on every run: it records every
  write request during the wipe (must be none), checks local data is gone, then checks the account
  still exists on the server. It refuses to run on any account that isn't a test account.
- **Kill switch.** Dashboard → Kill switch. The test server drops every test connection and refuses
  the test key at once (HTTP 423). Real users are not touched.
- **Auto-stop.** `watchdog/watchdog.mjs` stops k6 on high CPU, RAM, server delay, the kill switch,
  quiet time ending, or the server going silent for 30 s. k6 itself stops on the error and delay
  limits. All limits are in `config/limits.json` (dashboard → Settings).
- **Quiet time.** Heavy runs only start between 2 and 5 AM India time. Pressed at another time, the
  run is queued and `watch.yml` starts it at 2:05 AM.
- **New demo accounts every run.** Each load or phone run first makes brand-new demo accounts for
  itself (prefix `tr<run>_` or `td<run>_`), tests on them, then deletes them. No run reuses an account.
  The seed tool comes from GM1's build (R2 `tools/seed.mjs`), because real device keys need GM1's app code.
- **Demo accounts tested.** Each run adds every fresh account it made (chosen Dec 20) to `state/tested/`; the admin desk
  and the public page `/api/count` on the dashboard show the total and the 20,000 goal.
- **Stops at the goal.** Once 20,000 demo accounts are tested, every run (automatic or by hand) stops
  before it starts. To turn the farm back on, set the repository variable `FARM_GOAL` to a higher number.
- **Backup timer.** GitHub often skips timed jobs, so the dashboard's `/api/tick` (Vercel cron, once an
  hour) starts the watch workflow when it has not run for 25 minutes, and on Sunday 2–5 AM India time
  starts the weekly heavy run if GitHub missed it (once per week, marked in `state/weekly/`).
- **Weekly heavy run.** `watch.yml` also starts one heavy run every Sunday at about 2:10 AM India time,
  unless a load run is already going. Phones still run on every new version.
- **Rate limits stay on.** Only requests carrying the test key skip them; nothing is switched off.
- **No fake device IDs, no proxy rotation, no third-party platforms.** Real emulators and simulators
  on GitHub's machines, each signed in with its own test account.

## The 14 scenarios: what is automated today

| # | Scenario | Status |
| --- | --- | --- |
| 1 | Normal path | Partly: sign-in, lock/unlock, sign-out, 1-to-1 chat (text, emoji, long text), Premium gate, coupons, panic. Not yet: photos/files/voice notes, calls, push, search, Discover, Status, admin desk, update banner. |
| 2 | Two users across Android, web, iPhone | Partly: two users on web. Each phone talks to its own pair, so cross-platform pairs are not checked yet. |
| 3 | 1,000 messages a minute in one group | Not yet. Load runs use 1-to-1 chats. |
| 4 | Many calls at once | Not yet (needs phase 2 phones with camera and microphone). |
| 5 | Bad network | Not yet. |
| 6 | App killed during a call or upload | Partly: Android app killed and reopened after chatting, crash dialog and crash log checked. |
| 7 | Large files at and over the limit | Not yet. |
| 8 | Free user trying Premium | Yes (web). |
| 9 | Wrong PIN lockout | Partly: wrong password refused; the lockout count is not checked. |
| 10 | Expired or used invite/coupon | Partly: used and unknown coupons refused. Expired coupons and invites not yet. |
| 11 | Panic during chat, call or upload | Partly: panic from the unlock screen, with the server-side proof above. |
| 12 | Upgrade from the last version, data kept | Not yet. |
| 13 | Push while the app is closed | Not yet. |
| 14 | Server restart during load | By hand: press Reboot on the dashboard during a run. The watchdog stops the run after 30 s of silence and the report shows it. |

## Pass/fail limits (config/limits.json)

Sign-in under 2 s, message delivery under 1 s, errors under 1%, p95 message time under 1 s, zero
crashes, nothing left on the browser after a panic wipe. Call connect under 3 s and drops under 2%
are set but not measured until calls are tested. Auto-stop: errors over 2%, p95 over 3 s, CPU or
RAM over 85%.

## iPhone, honestly

- The scripted iPhone test is Playwright's WebKit engine (Safari's engine) with the iPhone 15 screen
  and touch profile.
- On top of that, a real iPhone Simulator on a macOS runner opens the test web app in Safari and
  records video and screenshots. Scripted taps inside the Simulator's Safari, and the "Add to Home
  Screen" app, need a paid Apple developer setup, so they are not automated.

## Free limits (checked on each service's own page)

- GitHub Actions, public repo: free minutes; 20 jobs at once, 5 of them macOS. So at most 20 phones
  at once, 5 of them iPhone. The 50 and 100 buttons stay greyed out until phase 2.
- Grafana Cloud k6 free: 500 virtual-user hours a month (only shard 0 streams there, if the token is set).
- Firebase Test Lab (Spark, free): 10 virtual and 5 physical device runs a day.
- Cloudflare R2: 10 GB storage free. Set a 30-day delete rule on the bucket.
- Vercel Hobby: Vercel Authentication is free.
- A heavy run's 15,000-user step needs about 8 runners. Whether the t3.micro test server reaches it
  is exactly what the heavy run measures; the report says where it breaks and what to change.

## Files

- `k6/load.js`, `k6/lib/socketio.js`: users who connect, send and receive messages.
- `watchdog/watchdog.mjs`: auto-stop. `report/report.mjs`, `report/merge.mjs`: the report.
- `devices/web`: Playwright tests. `devices/android`: Appium run. `devices/ios`: Simulator run.
- `.github/workflows/`: `run.yml` (load), `devices.yml` (phones), `robo.yml` (Test Lab), `watch.yml` (new versions, queued heavy runs).
- `dashboard/`: the Vercel dashboard.
- `cloudphones/PHASE2.md`: own cloud phones, later.

## Settings this repo needs (names only, never values)

Secrets: `TEST_API_URL`, `TEST_KEY`, `TEST_PASSWORD`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (the limited dashboard user: starts and stops the test server),
optional `MEDIA_R2_ACCESS_KEY_ID`, `MEDIA_R2_SECRET_ACCESS_KEY` (read-only key for gtex-media, for the new-APK watch),
optional `K6_CLOUD_TOKEN`, optional `FIREBASE_SA_KEY`.

Variables: `FARM_ON` = `true` turns on the 30-minute watch. Optional `FIREBASE_PROJECT`, `K6_CLOUD_STACK_ID`, `K6_CLOUD_PROJECT_ID`, `ROBO_USERNAME`, `MEDIA_BUCKET`, `APP_PREFIX`.

The test server is started by each run and stopped after it, unless another farm run is waiting (`scripts/server.sh`).
