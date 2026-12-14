# Production verification record

Status: **not yet performed.** No provider credentials or hosting accounts were available when this was written. Nothing below is claimed as passed. Fill in each row with the real outcome, date and evidence (screenshot, log line, dashboard reference) as the checks are run. Never paste keys.

## Verified locally (2026-12-14)

| Check | Result |
|---|---|
| `pnpm typecheck` | 4/4 tasks successful |
| `pnpm build` (after audit changes) | 3/3 tasks successful, exit 0 |
| API + contracts tests against local PostgreSQL 16 / Redis 7 | API 86/86, contracts 48/48 |
| Migrations from empty database | exercised by `test/schema.e2e.ts` |

## To verify on the submitter's own accounts

| Check | Outcome | Date | Evidence |
|---|---|---|---|
| Web production build on Vercel | | | |
| API starts on Render, migrations run (`node dist/migrate.js && node dist/main.js`) | | | |
| Neon PostgreSQL and managed Redis reachable (`/health`) | | | |
| Sign-up, email verification (Resend), login | | | |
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
