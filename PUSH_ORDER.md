# PUSH ORDER (gtex-testfarm repo)

The `testfarm/` folder in GM1 is the whole content of the public repo `gtex-testfarm`.
Everything inside `testfarm/` goes to the ROOT of `gtex-testfarm` (drop the `testfarm/` part of each path).

Once the empty public repo `gtex-testfarm` exists, Claude can push it for you in one go.
If you upload by hand in the GitHub web page, use this order:

1. `.gitignore`, `README.md`, `PUSH_MAP.md`, `PUSH_ORDER.md`
2. `config/limits.json`
3. `k6/`, `watchdog/`, `report/`, `scripts/`
4. `devices/`
5. `dashboard/` (all files except `node_modules/`)
6. `cloudphones/PHASE2.md`
7. `.github/workflows/` last (run.yml, devices.yml, robo.yml, watch.yml), so nothing runs before secrets are set.

Do NOT upload: `dashboard/node_modules/`, `results/`, `.vercel/`.

Files outside `testfarm/` (server test mode, test-server stack, seed and test-app build workflows) stay in GM1 and arrive there with the GM1 pull request.
