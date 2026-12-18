import { expect } from '@playwright/test';
import { env } from '../../lib/farm.mjs';

/** Screenshot every few seconds while a test runs (the dashboard grid shows the newest one). */
export function liveShots(page, testInfo, everySec = Number(process.env.SHOT_EVERY ?? 5)) {
  let n = 0;
  const id = setInterval(() => {
    const file = testInfo.outputPath(`live-${String(n++).padStart(4, '0')}.png`);
    page.screenshot({ path: file }).catch(() => undefined);
  }, everySec * 1000);
  return () => clearInterval(id);
}

/** Times a step and keeps it in the test's results, so the report can check the limits. */
export async function timed(testInfo, name, fn) {
  const t0 = Date.now();
  const out = await fn();
  testInfo.annotations.push({ type: 'timing', description: `${name}=${Date.now() - t0}` });
  return out;
}

export async function signIn(page, username) {
  const { password } = env();
  await page.goto('/');
  const landing = page.locator('button.lp-signin');
  const tab = page.getByRole('tab', { name: 'Sign in' });
  const user = page.getByLabel('Username', { exact: true });
  // Wait for the first screen to draw before deciding which one it is (slow phones can take a while).
  await expect(landing.or(tab).or(user).first()).toBeVisible({ timeout: 60_000 });
  if (await landing.isVisible().catch(() => false)) {
    await landing.click();
    await expect(tab.or(user).first()).toBeVisible({ timeout: 30_000 });
  }
  if (await tab.isVisible().catch(() => false)) await tab.click();
  await user.fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Main' }).or(page.getByRole('navigation', { name: 'Tabs' }))).toBeVisible({ timeout: 30_000 });
}

/** Desktop has a Settings button in the side rail; phones have "Me" in the bottom tabs instead. */
export async function openSettings(page) {
  const rail = page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Settings', exact: true });
  if (await rail.isVisible().catch(() => false)) return rail.click();
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: 'Me', exact: true }).click();
}

/** Opens the chat with the first contact (the seed pairs each account with one contact). */
export async function openFirstChat(page) {
  await page.getByRole('button', { name: 'Contacts' }).locator('visible=true').first().click();
  await page.getByRole('button', { name: 'Chat', exact: true }).first().click();
  await expect(page.getByLabel('Message')).toBeVisible();
}
