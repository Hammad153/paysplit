import path from 'node:path';
import { test } from '@playwright/test';
import { adminPayIn, api, createAccount, onboard } from './helpers';

/**
 * Regenerates the README screenshots from the running local stack (local adapters, not a live provider).
 * Skipped unless SCREENSHOTS=1:  SCREENSHOTS=1 pnpm exec playwright test --project=desktop-1440 screenshots
 */
test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to regenerate docs/screenshots');
const OUT = path.resolve(__dirname, '../../../../docs/screenshots');

test('capture the main screens', async ({ page, request, playwright, baseURL }) => {
  const { email } = await createAccount(request, 'shots');
  await onboard(request);
  await page.context().addCookies((await request.storageState()).cookies);
  const rent = await api<{ id: string }>(request, 'post', '/wallets', { name: 'Rent', category: 'RENT', targetKobo: 120_000_000 });
  const save = await api<{ id: string }>(request, 'post', '/wallets', { name: 'Savings', category: 'SAVINGS' });
  const a = await api<{ id: string }>(request, 'post', '/rules', { name: 'Rent 30%', destinationType: 'WALLET', destinationId: rent.id, method: 'PERCENT', value: 3000, priority: 1 });
  const b = await api<{ id: string }>(request, 'post', '/rules', { name: 'Savings', destinationType: 'WALLET', destinationId: save.id, method: 'FIXED', value: 5_000_000, priority: 2 });
  await api(request, 'post', `/rules/${a.id}/activate`);
  await api(request, 'post', `/rules/${b.id}/activate`);
  await adminPayIn(playwright, baseURL!, email, 50_000_000);
  await page.waitForTimeout(4000);
  for (const [name, url] of [['dashboard', '/dashboard'], ['rules', '/rules'], ['transactions', '/transactions'], ['destinations', '/destinations'], ['splits', '/splits']] as const) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
  }
});
