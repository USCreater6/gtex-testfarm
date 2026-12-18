import { test, expect } from '@playwright/test';
import { appAccounts, testApi, userApi } from '../../lib/farm.mjs';
import { signIn, openSettings } from './helpers.mjs';

const slot = Number(process.env.SLOT ?? 0);

test('Free account cannot turn on Premium features', async ({ page }) => {
  const me = (await appAccounts(slot * 2 + 2))[slot * 2 + 1];
  const st = await userApi('/premium', undefined, me.accessToken);
  test.skip(st.body.active === true, 'This account already has Premium');
  await signIn(page, me.username);
  await openSettings(page);
  await expect(page.getByRole('switch', { name: 'Panic PIN' })).toBeDisabled();
});

test('used and unknown coupons are refused', async () => {
  const [a, b] = await appAccounts(2);
  const { code } = await testApi('/test/coupon', { days: 1, maxUses: 1 });
  expect((await userApi('/premium/redeem', { code }, a.accessToken)).status).toBe(200);
  expect((await userApi('/premium/redeem', { code }, b.accessToken)).status).toBeGreaterThanOrEqual(400);
  expect((await userApi('/premium/redeem', { code: 'TEST-NOPE00000000' }, b.accessToken)).status).toBeGreaterThanOrEqual(400);
});
