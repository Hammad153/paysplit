import { expect, test } from '@playwright/test';
import { adminPayIn, api, createAccount, expectNoHorizontalOverflow, onboard, PASSWORD } from './helpers';

test('a new rule is reviewed first and saved as a draft until the user confirms', async ({ page, request }) => {
  await createAccount(request, 'review');
  await onboard(request);
  await page.context().addCookies((await request.storageState()).cookies);
  const wallet = await api<{ id: string }>(request, 'post', '/wallets', { name: 'Review pot', category: 'SAVINGS' });

  await page.goto('/rules?new=1');
  await page.getByLabel('Rule Name *').fill('Review me');
  await page.locator('#r-dest').selectOption(wallet.id);
  await page.getByLabel(/Amount/i).first().fill('5000');
  await page.getByRole('button', { name: 'Review Split Rule' }).click();

  const dialog = page.getByRole('dialog', { name: 'Review your rule' });
  await expect(dialog).toBeVisible();
  for (const text of ['Review me', 'Review pot', 'Fixed amount', '1 (1 runs first)']) await expect(dialog.getByText(text)).toBeVisible();
  // Nothing has been saved yet.
  expect((await api<unknown[]>(request, 'get', '/rules')).length).toBe(0);

  await dialog.getByRole('button', { name: 'Save as draft' }).click();
  await expect.poll(async () => (await api<{ status: string }[]>(request, 'get', '/rules')).map((r) => r.status)).toEqual(['DRAFT']);

  await page.getByRole('tab', { name: 'Draft' }).click();
  await page.getByRole('button', { name: 'View Review me' }).click();
  await expect(page.getByRole('dialog', { name: 'Review me' })).toBeVisible();
  await expect(page.getByText('This rule has not run yet')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('dashboard totals, rule history, notification switches, password-gated phone change and admin views', async ({ page, request, playwright, baseURL }) => {
  const { email } = await createAccount(request, 'closure');
  await onboard(request);
  await page.context().addCookies((await request.storageState()).cookies);
  const wallet = await api<{ id: string }>(request, 'post', '/wallets', { name: 'History pot', category: 'SAVINGS' });
  const rule = await api<{ id: string }>(request, 'post', '/rules', { name: 'History rule', destinationType: 'WALLET', destinationId: wallet.id, method: 'FIXED', value: 1_000_000, priority: 1 });
  await api(request, 'post', `/rules/${rule.id}/activate`);
  await adminPayIn(playwright, baseURL!, email, 10_000_000);
  await expect.poll(async () => (await api<{ items: unknown[] }>(request, 'get', `/rules/${rule.id}/executions`)).items.length, { timeout: 30_000 }).toBe(1);

  await page.goto('/dashboard');
  const totals = page.getByLabel('All-time totals');
  await expect(totals).toContainText('₦100,000');
  await expect(totals).toContainText('₦10,000');
  await expectNoHorizontalOverflow(page);

  await page.goto('/rules');
  await page.getByRole('button', { name: 'View History rule' }).click();
  const detail = page.getByRole('dialog', { name: 'History rule' });
  await expect(detail.getByText('Execution history')).toBeVisible();
  await expect(detail.getByText('Paid')).toBeVisible();

  // Notification categories: turn one off, the switch persists across a reload; mandatory notices stay on.
  await page.goto('/settings');
  const category = page.getByRole('switch', { name: 'Salary received' });
  await expect(category).toHaveAttribute('aria-checked', 'true');
  await category.click();
  await expect(category).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Salary received' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('switch', { name: 'These emails always send' })).toBeDisabled();

  // Changing an existing phone number needs the password.
  await api(request, 'patch', '/me/profile', { phoneNumber: '08031234567' });
  await page.reload();
  await page.getByLabel('Phone Number').fill('08121234567');
  await page.getByLabel('Current password').fill('wrong-password-1');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Enter your current password to change your phone number.')).toBeVisible();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Profile saved')).toBeVisible();
});

test('admin sees the audit log, unverified users and payment filters', async ({ page, playwright, baseURL }) => {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = await import('../../playwright.config');
  await page.goto('/admin/sign-in');
  await page.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Sign in|Log in/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText('Unverified Users')).toBeVisible();

  await page.goto('/admin/audit');
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto('/admin/payments');
  await page.getByLabel('Split status').selectOption('NOT_SPLIT');
  await page.getByLabel('From').fill('2001-01-01');
  await page.getByLabel('To').fill('2001-01-31');
  await expect(page.getByText('No payments match these filters')).toBeVisible();
  void playwright; void baseURL;
});
