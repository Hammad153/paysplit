# PaySplit

**PaySplit** is a full-stack salary automation platform. Each verified user is assigned a dedicated virtual collection account; whenever a salary payment lands, active split rules execute deterministically in priority order—allocating fixed amounts or percentages into internal savings wallets and external bank beneficiaries, while leaving any unallocated remainder in the salary account.

|                   |                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Live app**      | https://getpaysplit.vercel.app/                                                                                  |
| **Live API**      | https://getpaysplit.onrender.com (health: `/health`, OpenAPI docs: `/docs`)                                      |
| **Admin console** | https://getpaysplit.vercel.app/admin/sign-in (credentials are held by the submitter; see "Assessor walkthrough") |
| **Tool choices**  | [TOOL_CHOICE.md](TOOL_CHOICE.md)                                                                                 |
| **Demo video**    | _To be added later_                                                                                              |

The Render free tier sleeps when idle, so the first request after a pause can take about a minute.

## Implemented features

- Email and password sign-up with confirmation, emailed verification code, sign-in, password reset, session management.
- Nigerian identity verification (KYC) gate before a salary account is issued; the app explains why an unverified user cannot activate rules.
- Dedicated virtual salary account, with a salary ledger in integer kobo.
- Savings wallets (targets, descriptions, deposits, withdrawals) and masked external bank beneficiaries.
- Split rules: fixed or percentage, priority order, live allocation preview, a review-and-confirm step before activation, draft/active/paused states, and per-rule execution history.
- Automatic split on each salary credit, manual run-now, split history with per-rule outcomes, retries and reconciliation of unconfirmed transfers.
- Dashboard with balances, total salary received and total successfully allocated; transactions with filters, receipts and statements.
- Notification preferences per category (security and transactional notices always send); password-gated phone change.
- Admin console: user and verification statistics, salary payments (filter by date and status), split runs, test pay-in, and a read-only paginated audit log.

Payments and identity verification integrate with **Paystack (Test Mode)** and **Dojah (Sandbox)**—no real funds are moved.

## Architecture Overview

```
Paystack DVA Credit
   │  Webhook (HMAC-SHA512 verified on raw body)
   ▼
provider_events (deduped by event key) ──► salary_payments (1 per event)
   │
   ▼  BullMQ job (at most 1 split run per salary payment)
Split Engine (priority order) ──► Wallet Credit (double-entry ledger)
                              └─► Bank Payout   (Paystack transfer)
                                       │
                  transfer.success / failed / reversed webhooks
                  + periodic sweep reconciling UNCONFIRMED transfers
```

### Core Guarantees

- **Double-Entry Ledger (`apps/api/src/core/ledger.service.ts`):** Every financial movement posts a balanced transaction whose integer-kobo entries sum to zero. Account balances are locked (`FOR UPDATE`) on mutation and never edited directly.
- **Strict Idempotency (`apps/api/src/core/idempotency.ts`):**
  - Incoming webhooks are deduplicated by provider event key.
  - Each salary payment triggers at most one split run.
  - Outbound transfers use unique lowercase references (`ps-<run>-<pos>-<ts>`).
  - Manual `POST /splits/run-now` and `POST /wallets/:id/withdraw` require an `Idempotency-Key` claimed in PostgreSQL prior to execution.
- **Safe Timeout & Failure Handling:** Unconfirmed transfers stay `UNCONFIRMED` and are reconciled against the provider before any retry or refund. Failed or reversed payouts automatically credit funds back to the salary account.
- **Provider-Agnostic Ports (`apps/api/src/providers/ports.ts`):** Payments, KYC, and email sit behind clean interfaces (Paystack, Dojah and SMTP when deployed; `noop`/`log` adapters locally). Startup config validation rejects `noop`/`log` adapters in production.
- **Session Security:** Browser requests proxy through Next.js `/api/*` using an `httpOnly` cookie (`ps_session`) and CSRF header (`X-Requested-With: paysplit`), backed by server-side session rows checked on every request.

## Monorepo Structure

```
apps/api            NestJS 11, TypeORM, BullMQ, PostgreSQL, Redis
  src/common        Crypto, pagination, exception filter, Zod pipe, proxy IP middleware
  src/config        Validated environment loader (auto-loads .env locally)
  src/core          Ledger, transactions, idempotency, BullMQ jobs, audit, notifications
  src/database      DataSource, forward-only migrations, admin seeding
  src/entities      TypeORM entities
  src/modules       auth, onboarding, destinations, splits, activity, support, admin
  src/providers     Paystack, Dojah, SMTP/Resend, and noop/log adapters
  test/             End-to-end tests against PostgreSQL
apps/web            Next.js 15 (App Router), React 19, Tailwind CSS 4
  e2e/              Route smoke check; e2e/browser = Playwright acceptance tests
packages/contracts  Shared Zod schemas, enums, date helpers, and kobo math
```

## Local Setup

Prerequisites: **Node.js 22+**, **pnpm 10**, and **Docker**.

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Start PostgreSQL (`localhost:55440`) and Redis (`localhost:6390`):

   ```bash
   docker compose up -d
   ```

3. Configure environment files:

   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env.local
   ```

   Populate `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` in `apps/api/.env` (see `.env.example` for `openssl` commands). For offline/local runs without third-party keys, set:

   ```env
   PAYMENT_PROVIDER=noop
   KYC_PROVIDER=noop
   MAIL_PROVIDER=log
   ```

   Optionally set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to provision an admin user during migration.

4. Run database migrations:

   ```bash
   pnpm --filter @paysplit/api db:migrate
   ```

5. Start all apps in development mode:
   ```bash
   pnpm dev
   ```
   - Web app: `http://localhost:3100`
   - API server: `http://localhost:4100` (Swagger UI at `/docs`)

## Screenshots

Captured from the running app with local adapters (no live provider) by `apps/web/e2e/browser/screenshots.spec.ts` (`SCREENSHOTS=1 pnpm --filter @paysplit/web exec playwright test --project=desktop-1440 screenshots`).

| Dashboard                                          | Split rules with plan preview              |
| -------------------------------------------------- | ------------------------------------------ |
| ![Dashboard](docs/screenshots/dashboard.png)       | ![Split rules](docs/screenshots/rules.png) |
| **Transactions with totals and statements**        | **Split history**                          |
| ![Transactions](docs/screenshots/transactions.png) | ![Splits](docs/screenshots/splits.png)     |

## Verification & Tests

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter @paysplit/web exec playwright test      # browser acceptance, needs Postgres 55440 and Redis 6390
pnpm --filter @paysplit/api test:coverage
```

Last local run (2026-12-14; see `docs/ASSESSMENT_AUDIT.md` for the requirement matrix):

| Check                                                                         | Result                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck                                                                     | 4/4 tasks                                                                                                                                                                                                                                                                                                                                                            |
| Lint                                                                          | 0 errors, 6 warnings                                                                                                                                                                                                                                                                                                                                                 |
| API tests (Postgres 16 + Redis 7 in Docker)                                   | 26 files, 157 passed, 1 skipped (opt-in Redis-outage test, needs `REDIS_CONTAINER`)                                                                                                                                                                                                                                                                                  |
| Contracts tests                                                               | 58 passed                                                                                                                                                                                                                                                                                                                                                            |
| Browser acceptance (Chromium; 390, 768 and 1440 px)                           | 24 of 24 passed (8 tests x 3 viewports): sign-up with password, verification, sign-in and route protection, rule review and draft, wallet/rules/preview, automatic split, rule history, dashboard totals, notification switches, password-gated phone change, transactions, filters, statements, receipts, cross-user isolation, admin audit log and payment filters |
| API coverage (v8), measured before the final closure pass and not re-measured | 71.3% lines, 81.0% branches, 73.2% functions. Lowest areas are the provider HTTP adapters (mocked-fetch tests only), `bootstrap.ts` and `migrate.ts`                                                                                                                                                                                                                 |

What the tests do and do not prove:

- The API e2e suites run the real app against real Postgres and Redis, including a real BullMQ worker (`test/queue.e2e.ts`). Payment and KYC providers are **fake or noop adapters**; adapter tests use a mocked `fetch`. None of this proves behaviour against the live Paystack or Dojah sandboxes (`docs/PRODUCTION_VERIFICATION.md`).
- The browser suite runs with `DISABLE_RATE_LIMIT=true` because every test shares one client address. The API refuses that setting in staging and production, and rate limiting is exercised separately in the API suite.
- The admin "test pay-in" credits the user through our own event pipeline (`ADMIN_TEST`); it is not a payment made through Paystack, and it does not count toward admin statistics.

## Deployment

| Service            | Platform                                | Notes                                                                                                              |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Web                | Vercel (`apps/web/vercel.json`)         | Next.js; `/api/*` is rewritten to the API using `API_URL` (build-time)                                             |
| API + worker       | Render free web service (`render.yaml`) | `start:prod` applies migrations, then starts the API; the BullMQ worker runs in the same process (`RUN_JOBS=true`) |
| Database           | Neon Postgres                           | Forward-only migrations run at API start                                                                           |
| Queue / rate limit | Redis (Upstash)                         | BullMQ and the throttler                                                                                           |

The API runs with `APP_ENV=staging`: live provider keys and `noop`/`log` adapters are refused at boot. The Paystack webhook URL is `https://getpaysplit.onrender.com/webhooks/payments/paystack`. Every environment variable is listed in [docs/OWNER_SETUP.md](docs/OWNER_SETUP.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md); no secret is stored in this repository.

## Assessor walkthrough

**User flow** (https://getpaysplit.vercel.app/): sign up with an email you can read, enter the emailed code, complete identity verification (Nigerian sandbox data), then create a savings wallet and a split rule. Use the preview, review and confirm the rule, and check Settings for notification categories. Use the rule's name to open its history.

**Admin flow** (`/admin/sign-in`, credentials from the submitter): open Users to find your account, use the test pay-in to credit a salary, then watch the split run under Split runs, the payment under Payments (filter by date and status), and the entries under Audit log. The test pay-in is an internal simulated credit (`ADMIN_TEST`), **not** a payment through Paystack.

## Status, audit and known limitations

- Requirement matrix (PRD FR-01 to FR-33, with gaps) and defects: [docs/ASSESSMENT_AUDIT.md](docs/ASSESSMENT_AUDIT.md). Provider and deployment checks: [docs/PRODUCTION_VERIFICATION.md](docs/PRODUCTION_VERIFICATION.md) (**not yet run against live sandboxes**). Provider choice: [docs/PAYMENT_PROVIDER_ASSESSMENT.md](docs/PAYMENT_PROVIDER_ASSESSMENT.md). Setup the owner must do: [docs/OWNER_SETUP.md](docs/OWNER_SETUP.md). Deployment: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Origin and changes: [docs/CONTRIBUTIONS.md](docs/CONTRIBUTIONS.md). Demo: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).
- Known gaps: Nigeria only (no international KYC), verification by emailed code only, email notifications only (no push or SMS), no account closure, no reconfiguring a rule from a destination's detail view. The Figma file could not be fetched, so visual fidelity to it is unchecked.

## Scope & Sandbox Notes

- Paystack runs in test mode and Dojah in sandbox; no real money moves and live keys are refused.
- **Not verified against live providers:** whether a Paystack demo-bank pay-in fires `charge.success`, whether dedicated-account assignment accepts `test-bank`, and whether test transfers emit `transfer.*` webhooks. Those flows are covered only by local adapters and mocked-fetch tests. Results from the deployed environment are not claimed here.
- Test results above are from the local run on 2026-12-14, before deployment; the deployed site was not re-tested by this suite.

## Contributions and attribution

This work started from an existing PaySplit implementation received as a reference, and its git history is preserved unchanged (baseline commit `cea3ab7`). Every later change is a separate commit, listed with its purpose in [docs/CONTRIBUTIONS.md](docs/CONTRIBUTIONS.md). Some changes were made with Claude Code assistance, recorded as `Co-Authored-By` trailers on those commits. Original-author, licence and permission details are for the submitter to complete in that file.
