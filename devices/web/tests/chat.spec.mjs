import { test, expect } from '@playwright/test';
import { appAccounts } from '../../lib/farm.mjs';
import { liveShots, signIn, openFirstChat } from './helpers.mjs';

const slot = Number(process.env.SLOT ?? 0);

// Two users on two browsers: text, emoji and long text, each must arrive at the other side.
test('1-to-1 chat between two test accounts', async ({ browser }, info) => {
  const accounts = await appAccounts(slot * 2 + 2);
  const [a, b] = [accounts[slot * 2], accounts[slot * 2 + 1]];
  const ctxA = await browser.newContext({ recordVideo: { dir: info.outputPath('a') } });
  const ctxB = await browser.newContext({ recordVideo: { dir: info.outputPath('b') } });
  const pa = await ctxA.newPage();
  const pb = await ctxB.newPage();
  const stopA = liveShots(pa, info);
  await signIn(pa, a.username);
  await signIn(pb, b.username);
  await openFirstChat(pa);
  await openFirstChat(pb);

  const texts = [`farm ${Date.now()}`, 'emoji 😀🎉👍', 'long '.repeat(400).trim()];
  for (const t of texts) {
    const t0 = Date.now();
    await pa.getByLabel('Message').fill(t);
    await pa.getByRole('button', { name: 'Send' }).click();
    await expect(pb.getByText(t.slice(0, 60), { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    info.annotations.push({ type: 'timing', description: `delivery_ms=${Date.now() - t0}` });
  }
  stopA();
  await ctxA.close();
  await ctxB.close();
});
