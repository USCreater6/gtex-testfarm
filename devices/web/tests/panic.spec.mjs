import { test, expect } from '@playwright/test';
import { appAccounts, accountExists, makePremium } from '../../lib/farm.mjs';
import { liveShots, signIn, openSettings } from './helpers.mjs';

const slot = Number(process.env.SLOT ?? 0);

// Proof that the panic PIN only wipes this browser: no call to the server deletes anything,
// local data is gone, and the account is still on the server afterwards.
test('panic PIN wipes this browser only (test account)', async ({ page }, info) => {
  const stop = liveShots(page, info);
  const me = (await appAccounts(slot * 2 + 1))[slot * 2];
  if (!me.username.startsWith('t')) throw new Error('Panic test runs on test accounts only');
  await makePremium(me.accessToken);

  const writes = [];
  page.on('request', (r) => {
    if (['DELETE', 'POST', 'PUT', 'PATCH'].includes(r.method())) writes.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });

  await signIn(page, me.username);
  await openSettings(page);
  await page.getByRole('switch', { name: 'Panic PIN' }).click();
  await page.getByPlaceholder('Panic PIN').fill('482913');
  await page.getByPlaceholder('Type it again').fill('482913');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const panicBefore = await page.evaluate(() => localStorage.getItem('gtex.panic'));
  await page.getByRole('button', { name: 'Lock now' }).click();

  writes.length = 0;
  await page.getByLabel('Password', { exact: true }).fill('482913');
  await page.getByRole('button', { name: /^Unlock/ }).click();
  await expect(page.getByRole('tab', { name: 'Create account' }).or(page.locator('button.lp-signin'))).toBeVisible();

  // 1. Nothing was sent to the server during the wipe.
  expect(writes.filter((w) => !w.includes('/auth/pow'))).toEqual([]);
  // 2. Local data is gone. The app always keeps one panic record, a fresh decoy after a wipe,
  // so storage never shows whether a panic PIN was set. It must not be the old PIN's record.
  const left = await page.evaluate(async () => ({
    keys: Object.keys(localStorage).filter((k) => k.startsWith('gtex') && k !== 'gtex.panic'),
    panic: localStorage.getItem('gtex.panic'),
    dbs: (await indexedDB.databases?.())?.map((d) => d.name) ?? [],
  }));
  expect(left.keys).toEqual([]);
  expect(left.panic).not.toEqual(panicBefore);
  info.annotations.push({ type: 'panic', description: JSON.stringify(left) });
  // 3. The account still exists on the server.
  expect(await accountExists(me.username)).toBe(true);
  stop();
});
