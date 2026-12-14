import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:3100',
  SESSION_SECRET: 'a'.repeat(40),
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};
const sandbox = {
  ...base,
  PAYMENT_PROVIDER: 'paystack',
  PAYSTACK_SECRET_KEY: 'sk_test_example_not_a_real_key',
  KYC_PROVIDER: 'dojah',
  DOJAH_APP_ID: 'app',
  DOJAH_SECRET_KEY: 'secret',
  DOJAH_BASE_URL: 'https://sandbox.dojah.io',
  MAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'smtp.example.test',
  SMTP_USER: 'user',
  SMTP_PASS: 'pass',
  MAIL_FROM: 'PaySplit <no-reply@example.test>',
};
const env = (over: Record<string, string>) => () => loadEnv({ ...sandbox, ...over } as NodeJS.ProcessEnv);

describe('sandbox-only configuration', () => {
  it('accepts a complete sandbox configuration in every environment', () => {
    for (const APP_ENV of ['local', 'staging', 'production']) expect(env({ APP_ENV })()).toMatchObject({ APP_ENV });
  });

  it('refuses a live Paystack key everywhere', () => {
    for (const APP_ENV of ['local', 'test', 'staging', 'production'])
      expect(env({ APP_ENV, PAYSTACK_SECRET_KEY: 'sk_live_example_not_a_real_key' })).toThrow(/sandbox|live/i);
  });

  it('requires a Paystack test key in deployed environments', () => {
    expect(env({ APP_ENV: 'staging', PAYSTACK_SECRET_KEY: 'whatever' })).toThrow(/sk_test_/);
    expect(env({ APP_ENV: 'production', PAYSTACK_SECRET_KEY: 'whatever' })).toThrow(/sk_test_/);
  });

  it('refuses any Dojah host other than the sandbox', () => {
    expect(env({ APP_ENV: 'staging', DOJAH_BASE_URL: 'https://api.dojah.io' })).toThrow(/sandbox\.dojah\.io/);
    expect(env({ APP_ENV: 'local', DOJAH_BASE_URL: 'https://api.dojah.io' })).toThrow(/sandbox\.dojah\.io/);
  });

  it('refuses noop and log providers in staging and production, but not locally or in tests', () => {
    for (const APP_ENV of ['staging', 'production']) {
      expect(env({ APP_ENV, PAYMENT_PROVIDER: 'noop' })).toThrow(/noop|deployed/i);
      expect(env({ APP_ENV, KYC_PROVIDER: 'noop' })).toThrow(/noop|deployed/i);
      expect(env({ APP_ENV, MAIL_PROVIDER: 'log' })).toThrow(/noop|deployed|log/i);
    }
    expect(env({ APP_ENV: 'local', PAYMENT_PROVIDER: 'noop', KYC_PROVIDER: 'noop', MAIL_PROVIDER: 'log' })()).toBeTruthy();
    expect(env({ APP_ENV: 'test', PAYMENT_PROVIDER: 'noop', KYC_PROVIDER: 'noop', MAIL_PROVIDER: 'log' })()).toBeTruthy();
  });

  it('requires SMTP settings when SMTP mail is selected', () => {
    expect(env({ APP_ENV: 'staging', SMTP_HOST: '' })).toThrow(/SMTP_HOST/);
  });
});

describe('DISABLE_RATE_LIMIT (browser acceptance runs only)', () => {
  it('is off by default and allowed locally', () => {
    expect(env({ APP_ENV: 'local' })().DISABLE_RATE_LIMIT).toBe(false);
    expect(env({ APP_ENV: 'local', DISABLE_RATE_LIMIT: 'true' })().DISABLE_RATE_LIMIT).toBe(true);
  });
  it('is refused in staging and production', () => {
    for (const APP_ENV of ['staging', 'production'])
      expect(env({ APP_ENV, DISABLE_RATE_LIMIT: 'true' })).toThrow(/rate limiting cannot be disabled/);
  });
});
