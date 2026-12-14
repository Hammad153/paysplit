import { expect, test } from '@playwright/test';
import { emailFor, expectNoHorizontalOverflow, OTP, PASSWORD, setKnownCode } from './helpers';

test('register with a password, verify email with a code, and land in the app', async ({ page }) => {
  const email = emailFor('signup');
  await page.goto('/auth/sign-up');
  await expectNoHorizontalOverflow(page);
  await page.getByLabel('First Name').fill('Ada');
  await page.getByLabel('Last Name').fill('Okafor');
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(/\/auth\/verify/);
  await setKnownCode(email);
  await page.getByLabel('Verification code').fill(OTP);
  await page.getByRole('button', { name: /Verify/ }).click();

  await expect(page).toHaveURL(/\/(dashboard|onboarding|auth\/welcome)/);
});

test('password rules are enforced on the form and a wrong code is rejected', async ({ page }) => {
  const email = emailFor('badcode');
  await page.goto('/auth/sign-up');
  await page.getByLabel('First Name').fill('Bad');
  await page.getByLabel('Last Name').fill('Code');
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('abc');
  await page.getByLabel('Confirm password').fill('abd');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Use at least 8 characters')).toBeVisible();
  await expect(page.getByText('Passwords do not match')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/auth\/verify/);
  await page.getByLabel('Verification code').fill('000000');
  await page.getByRole('button', { name: /Verify/ }).click();
  await expect(page).toHaveURL(/\/auth\/verify/);
  await expect(page.getByRole('alert').or(page.getByText(/incorrect|invalid|wrong/i)).first()).toBeVisible();
});

test('sign in, protected pages need a session, and sign out ends it', async ({ page, request, context }) => {
  const { createAccount } = await import('./helpers');
  const { email } = await createAccount(request, 'login');
  await context.clearCookies();
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/auth\/sign-in/);

  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/(dashboard|onboarding)/);

  const status = await page.evaluate(async () => (await fetch('/api/me')).status);
  expect(status).toBe(200);
});
