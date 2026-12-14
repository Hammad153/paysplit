# Production verification record

Status: **not yet performed.** No provider credentials or hosting accounts were available when this was written. Nothing below is claimed as passed. Fill in each row with the real outcome, date and evidence (screenshot, log line, dashboard reference) as the checks are run. Never paste keys.

## Verified locally (2026-12-14, local adapters only)

| Check | Result |
|---|---|
| `pnpm typecheck` | 4/4 tasks successful |
| `pnpm lint` | 0 errors, 6 warnings |
| API tests against local PostgreSQL 16 / Redis 7 (real BullMQ worker included) | all passing (157 passed, 1 opt-in skipped) |
| Contracts tests | 58 passed |
| `pnpm install --frozen-lockfile`, `pnpm build` (3/3), `apps/api/dist/main.js` and `migrate.js` present as `start:prod` expects | passed |
| Playwright, Chromium at 390 / 768 / 1440 px | 24 of 24 passed |
| API coverage (measured before the final closure pass) | 71.3% lines, 81.0% branches |
| Migrations from empty database | exercised by `test/schema.e2e.ts` and the browser run |

None of these touch a live provider. CI (`.github/workflows/ci.yml`) and the Render and Vercel configs have **never been run**.

## To verify on the submitter's own accounts

| Check | Outcome | Date | Evidence |
|---|---|---|---|
| Web production build on Vercel | | | |
| API starts on Render, migrations run (`node dist/migrate.js && node dist/main.js`) | | | |
| Neon PostgreSQL and managed Redis reachable (`/health`) | | | |
| Sign-up, email verification (ZeptoMail SMTP or Resend), login | | | |
| BVN/NIN lookup via Dojah sandbox | | | |
| Selfie liveness via Dojah sandbox | | | |
| Paystack dedicated account provisioned | | | |
| Sandbox salary pay-in received (note how it was triggered; the admin test pay-in does not count as a provider pay-in) | | | |
| Automatic split after confirmed funding | | | |
| Manual Run Now: repeat with the same Idempotency-Key returns the same run | | | |
| Beneficiary payout (Paystack test transfer) reaches success/failed webhook | | | |
| Wallet allocation and wallet-to-salary withdrawal | | | |
| Receipt and statement downloads (PDF/CSV) | | | |
| Webhook with bad signature rejected (401) | | | |
| Same webhook sent twice books once | | | |
| Worker restart: pending transfer is reconciled | | | |

Known sandbox caveats to record when testing: Paystack transfers fail if OTP is enabled on the integration (the adapter reports this), and test-mode dedicated accounts may need Paystack-side enablement.

Unconfirmed assumptions to settle on the first live run (see `docs/PAYMENT_PROVIDER_ASSESSMENT.md`): whether a Paystack demo-bank pay-in into a test dedicated account fires `charge.success`, whether dedicated-account assignment accepts `test-bank`, and whether test transfers emit `transfer.*` webhooks. If the pay-in does not deliver a webhook, a signed replay would be a weaker demonstration and must be described as such.
