// Android feature run with Appium (UiAutomator2) on a real Android emulator.
// Each emulator signs in with its own seeded test account (SLOT). No fake device IDs, no proxies.
// Needs: an Appium server on 127.0.0.1:4723 and APK_PATH (a test build that points at the test server).
import { remote } from 'webdriverio';
import fs from 'node:fs';
import path from 'node:path';
import { appAccounts, env } from '../lib/farm.mjs';

const slot = Number(process.env.SLOT ?? 0);
const label = process.env.DEVICE_LABEL ?? `android-${slot}`;
const out = path.resolve('../../results/devices', label);
fs.mkdirSync(out, { recursive: true });

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
  } catch (e) {
    // What the screen said when the step failed (visible texts and labels only), for the job log and report.
    const screen = await driver
      .getPageSource()
      .then((x) =>
        x
          .split('<')
          // Never typed fields: a password must not reach the log.
          .filter((n) => !/^android\.widget\.EditText|password="true"/.test(n))
          .flatMap((n) => [...n.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]))
          .filter(Boolean)
          .slice(0, 40),
      )
      .catch(() => []);
    console.log(`Step "${name}" failed. Screen showed: ${JSON.stringify(screen)}`);
    results.push({ name, ok: false, ms: Date.now() - t0, error: String(e?.message ?? e).slice(0, 300), screen });
    throw e;
  }
};

const { password } = env();
const accounts = await appAccounts(slot * 2 + 2);
const me = accounts[slot * 2];

const driver = await remote({
  hostname: '127.0.0.1',
  port: 4723,
  logLevel: 'warn',
  connectionRetryTimeout: 300000,
  capabilities: {
    platformName: 'Android',
    'appium:automationName': 'UiAutomator2',
    'appium:app': path.resolve(process.env.APK_PATH ?? 'gtex-test.apk'),
    'appium:autoGrantPermissions': true,
    'appium:newCommandTimeout': 240,
    // Older Android versions on the slow software emulator need more than the default 20 s to open the app.
    'appium:appWaitDuration': 120000,
    'appium:uiautomator2ServerLaunchTimeout': 120000,
    'appium:adbExecTimeout': 60000,
  },
});

const byText = (t) => driver.$(`//*[@text=${JSON.stringify(t)}]`);
const byLabel = (l) => driver.$(`~${l}`);
const fieldUnder = (labelText) =>
  driver.$(`//android.widget.TextView[@text=${JSON.stringify(labelText)}]/following-sibling::android.widget.EditText[1]`);

let failed = false;
try {
  await driver.startRecordingScreen({ timeLimit: 600 });
  await step('open app', async () => {
    // A slow emulator can show "<system app> isn't responding" over our app; tap Wait and keep going.
    const end = Date.now() + 120_000;
    while (Date.now() < end) {
      if (await (await byText('Sign in')).isDisplayed().catch(() => false)) return;
      const wait = await byText('Wait');
      if (await wait.isDisplayed().catch(() => false)) await wait.click().catch(() => undefined);
      await driver.pause(2000);
    }
    throw new Error('The Sign in screen did not show');
  });
  await step('password sign-in', async () => {
    await (await byText('Sign in')).click();
    await (await fieldUnder('Username')).setValue(me.username);
    await (await fieldUnder('Password')).setValue(password);
    const buttons = await driver.$$('//*[@text="Sign in"]');
    await buttons[buttons.length - 1].click();
    // The app unlocks the account key from the password on the phone itself; on a CI emulator that
    // alone takes about a minute, so allow three.
    await (await byLabel('Chats')).waitForDisplayed({ timeout: 180_000 });
  });
  await step('open chat with contact', async () => {
    await (await byLabel('Contacts')).click();
    await (await byText('Chat')).click();
    await (await byLabel('Message')).waitForDisplayed({ timeout: 20_000 });
  });
  await step('send text and emoji', async () => {
    for (const t of [`android ${Date.now()}`, 'emoji 😀🎉']) {
      await (await byLabel('Message')).setValue(t);
      await (await byLabel('Send')).click();
      await (await driver.$(`//*[contains(@text, ${JSON.stringify(t.slice(0, 20))})]`)).waitForDisplayed({ timeout: 15_000 });
    }
  });
  await step('call buttons shown', async () => {
    await (await byLabel('Voice call')).waitForDisplayed();
    await (await byLabel('Video call')).waitForDisplayed();
  });
  await step('app killed and opened again', async () => {
    const pkg = await driver.getCurrentPackage();
    await driver.terminateApp(pkg);
    await driver.activateApp(pkg);
    await driver.pause(5000);
    const crashed = await driver
      .$('//*[contains(@text, "keeps stopping") or contains(@text, "has stopped")]')
      .isDisplayed()
      .catch(() => false);
    if (crashed) throw new Error('App crash dialog shown');
  });
} catch {
  failed = true;
} finally {
  try {
    const video = await driver.stopRecordingScreen();
    fs.writeFileSync(path.join(out, 'video.mp4'), Buffer.from(video, 'base64'));
  } catch {}
  try {
    const log = await driver.getLogs('logcat');
    const crashes = log.filter((l) => /FATAL EXCEPTION|ANR in/.test(l.message)).map((l) => l.message);
    fs.writeFileSync(path.join(out, 'crashes.json'), JSON.stringify(crashes, null, 2));
    if (crashes.length) failed = true;
  } catch {}
  await driver.deleteSession().catch(() => undefined);
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ device: label, account: me.username, failed, steps: results }, null, 2));
}
process.exit(failed ? 1 : 0);
