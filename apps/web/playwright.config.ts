import { defineConfig } from '@playwright/test';

/**
 * Browser acceptance tests. They run the real API (built) and the real Next.js app against a throwaway
 * Postgres database and Redis database 7, with the LOCAL adapters (noop payments and KYC, log mail).
 * Nothing here talks to Paystack, Dojah or a mail provider: results are local-adapter evidence only and are
 * kept separate from live sandbox verification (docs/PRODUCTION_VERIFICATION.md).
 */
const API_PORT = 4101;
const WEB_PORT = 3101;
export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://paysplit:paysplit@localhost:55440/paysplit_browser';
export const ADMIN_EMAIL = 'admin@browser.test';
export const ADMIN_PASSWORD = 'Browser-Admin-Pass-1';

const apiEnv = {
  APP_ENV: 'local',
  PORT: String(API_PORT),
  DATABASE_URL: E2E_DATABASE_URL,
  DATABASE_SSL: 'false',
  REDIS_URL: process.env.E2E_REDIS_URL ?? 'redis://localhost:6390/7',
  WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
  SESSION_SECRET: 'browser-test-session-secret-0123456789abcdef',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
  PAYMENT_PROVIDER: 'noop',
  KYC_PROVIDER: 'noop',
  MAIL_PROVIDER: 'log',
  RUN_JOBS: 'true',
        DISABLE_RATE_LIMIT: 'true',
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
};

export default defineConfig({
  testDir: './e2e/browser',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mobile-390', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'tablet-768', use: { browserName: 'chromium', viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1440', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      command: 'node e2e/browser/prepare-db.mjs && pnpm --filter @paysplit/api build && cd ../api && node dist/migrate.js && node dist/main.js',
      url: `http://localhost:${API_PORT}/health`,
      env: apiEnv,
      timeout: 240_000,
      reuseExistingServer: false,
    },
    {
      command: `(pnpm build || pnpm build) && pnpm exec next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_URL: `http://localhost:${API_PORT}`, NODE_ENV: 'production' },
      timeout: 400_000,
      reuseExistingServer: false,
    },
  ],
});
