// Before a phone run: each phone test account keeps only its first device (the one the seed made).
// Every run signs in on fresh phones and browsers, and the app allows 5 devices per account, so
// without this the accounts fill up after a few runs and sign-in stops. Test accounts only: it uses
// /test/sessions (test server only, is_test accounts only) and the normal remove-device route.
import { env, testApi, userApi } from './farm.mjs';

const { prefix } = env();
const { sessions } = await testApi('/test/sessions', { prefix, offset: 0, limit: 500 });
const first = new Map();
for (const s of sessions) if (!first.has(s.username)) first.set(s.username, s);

let removed = 0;
let failed = 0;
for (const s of first.values()) {
  const r = await userApi('/devices', undefined, s.accessToken);
  if (r.status !== 200) {
    failed++;
    continue;
  }
  for (const d of r.body.devices ?? []) {
    if (d.id === s.deviceId) continue;
    const del = await userApi(`/devices/${d.id}`, undefined, s.accessToken, 'DELETE');
    if (del.status === 204) removed++;
    else failed++;
  }
}
console.log(`Phone test accounts: ${first.size}. Old devices removed: ${removed}. Not removed: ${failed}.`);
if (failed) process.exitCode = 1;
