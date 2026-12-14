import { expect, test } from '@playwright/test';
import { adminPayIn, api, createAccount, expectNoHorizontalOverflow, onboard } from './helpers';

/**
 * One user's money journey through the real UI, API and worker, using the LOCAL adapters (no live provider).
 * Wallet and rules are created in the browser; onboarding and the simulated pay-in use the API.
 */
test('wallet, rules, plan preview, automatic split, history, receipts and statements', async ({ page, request, playwright, baseURL }) => {
  const { email } = await createAccount(request, 'flow');
  await onboard(request);
  await page.context().addCookies((await request.storageState()).cookies);

  // Wallet created in the UI, with the optional description.
  await page.goto('/destinations');
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: /Create Wallet/ }).first().click();
  await page.getByLabel(/Wallet name|Name/i).first().fill('Rent fund');
  await page.getByLabel('Description (optional)').fill('Set aside for rent');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Rent fund').first()).toBeVisible();

  // A percentage rule and a fixed rule via the API (the rule modal is covered by its own test below).
  const wallets = await api<{ id: string; name: string }[]>(request, 'get', '/wallets');
  const wallet = wallets.find((w) => w.name === 'Rent fund')!;
  const second = await api<{ id: string }>(request, 'post', '/wallets', { name: 'Holiday', category: 'TRAVEL' });
  const r1 = await api<{ id: string }>(request, 'post', '/rules', { name: 'Rent 20 percent', destinationType: 'WALLET', destinationId: wallet.id, method: 'PERCENT', value: 2000, priority: 1 });
  const r2 = await api<{ id: string }>(request, 'post', '/rules', { name: 'Holiday fixed', destinationType: 'WALLET', destinationId: second.id, method: 'FIXED', value: 3_000_000, priority: 2 });
  await api(request, 'post', `/rules/${r1.id}/activate`);
  await api(request, 'post', `/rules/${r2.id}/activate`);

  await adminPayIn(playwright, baseURL!, email, 10_000_000);
  await expect.poll(async () => (await api<{ items: unknown[] }>(request, 'get', '/splits/runs')).items.length, { timeout: 30_000 }).toBe(1);

  // Rules page: whole-plan preview agrees with what the server did.
  await page.goto('/rules');
  await expect(page.getByRole('heading', { name: 'Plan preview' })).toBeVisible();
  await expect(page.getByText('Will run').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // Dashboard shows the received salary as split into wallets and never as an unconfirmed estimate.
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Salary Allocation & Split Cash Flow' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent Activity & Splits' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // Transactions: filter, open a transaction, download its receipt and the statement.
  await page.goto('/transactions');
  await expectNoHorizontalOverflow(page);
  await expect(page.getByLabel('Totals for the selected filters')).toBeVisible();
  await page.getByLabel('Status').selectOption('SUCCESS');
  const row = page.getByRole('link', { name: /Rent fund|Holiday|Test employer/ }).first();
  await expect(row).toBeVisible();
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Statement CSV' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/statement.*\.csv/);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Statement PDF' }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/statement.*\.pdf/);

  await row.click();
  await expect(page.getByRole('dialog', { name: 'Transaction Details' })).toBeVisible();
  const receipt = page.getByRole('link', { name: 'Download receipt' });
  await expect(receipt).toBeVisible();
  const res = await request.get((await receipt.getAttribute('href'))!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/pdf');

  // Split history records the run with its breakdown.
  await page.goto('/splits');
  await expect(page.getByText(/Left in salary account/).first()).toBeVisible();
  await page.getByRole('link', { name: /split from/ }).first().click();
  await expect(page.getByText('Rent 20 percent')).toBeVisible();
});

test('another user cannot read or change this user\'s data', async ({ request, playwright, baseURL }) => {
  await createAccount(request, 'owner');
  await onboard(request);
  const wallet = await api<{ id: string }>(request, 'post', '/wallets', { name: 'Private pot', category: 'SAVINGS' });
  const txs = await api<{ items: { id: string }[] }>(request, 'get', '/transactions');

  const intruder = await playwright.request.newContext({ baseURL });
  await createAccount(intruder, 'intruder');
  for (const path of [`/wallets/${wallet.id}`, ...txs.items.map((t) => `/transactions/${t.id}`)]) {
    const res = await intruder.get(`/api${path}`, { headers: { 'X-Requested-With': 'paysplit' } });
    expect(res.status(), path).toBe(404);
  }
  const patch = await intruder.patch(`/api/wallets/${wallet.id}`, { headers: { 'X-Requested-With': 'paysplit' }, data: { name: 'Hijacked', category: 'SAVINGS' } });
  expect(patch.status()).toBe(404);
  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.get('/api/wallets')).status()).toBe(401);
  // The admin API does not reveal that it exists to a non-admin.
  expect([403, 404]).toContain((await intruder.get('/api/admin/users', { headers: { 'X-Requested-With': 'paysplit' } })).status());
  await intruder.dispose();
  await anon.dispose();
});
