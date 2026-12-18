import { test, expect } from '@playwright/test';
import { appAccounts } from '../../lib/farm.mjs';
import { liveShots, signIn, timed, openSettings } from './helpers.mjs';

const slot = Number(process.env.SLOT ?? 0);

test('password sign-in, lock, unlock and sign out', async ({ page }, info) => {
  const stop = liveShots(page, info);
  const me = (await appAccounts(slot * 2 + 1))[slot * 2];
  await timed(info, 'login_ms', () => signIn(page, me.username));

  await openSettings(page);
  await page.getByRole('button', { name: 'Lock now' }).click();
  await expect(page.getByRole('heading', { name: 'Unlock GTex' }).or(page.getByText('Unlock GTex'))).toBeVisible();

  // Wrong password is refused.
  await page.getByLabel('Password', { exact: true }).fill('wrong-password-123');
  await page.getByRole('button', { name: /^Unlock/ }).click();
  await expect(page.getByRole('alert')).toContainText('Wrong password');

  await page.getByLabel('Password', { exact: true }).fill(process.env.TEST_PASSWORD);
  await page.getByRole('button', { name: /^Unlock/ }).click();
  await expect(page.getByRole('navigation', { name: 'Main' }).or(page.getByRole('navigation', { name: 'Tabs' }))).toBeVisible();

  await openSettings(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('tab', { name: 'Sign in' }).or(page.locator('button.lp-signin'))).toBeVisible({ timeout: 20_000 });
  stop();
});
