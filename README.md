# PaySplit

**PaySplit** is a full-stack salary automation platform. Each verified user is assigned a dedicated virtual collection account; whenever a salary payment lands, active split rules execute deterministically in priority order—allocating fixed amounts or percentages into internal savings wallets and external bank beneficiaries, while leaving any unallocated remainder in the salary account.

- **Local Web:** `http://localhost:3100`
- **Local API:** `http://localhost:4100` (OpenAPI docs at `/docs`, health at `/health`)
- **Admin Console:** `/admin/sign-in`
- **Tool-Choice Writeup:** [TOOL_CHOICE.md](TOOL_CHOICE.md)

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
- **Provider-Agnostic Ports (`apps/api/src/providers/ports.ts`):** Payments, KYC, and email sit behind clean interfaces (`Paystack`, `Dojah`, `Resend` in production; `noop`/`log` adapters locally). Startup config validation rejects `noop`/`log` adapters in production.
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
  src/providers     Paystack, Dojah, Resend, and noop/log adapters
  test/             End-to-end tests against PostgreSQL
apps/web            Next.js 15 (App Router), React 19, Tailwind CSS 4
  e2e/              Route and HTTP smoke checks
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

## Verification & Tests

```bash
pnpm typecheck
pnpm test
```

- **Contracts (`packages/contracts`):** Vitest unit tests for kobo arithmetic, phone/calendar validation, and Zod schemas.
- **API (`apps/api`):** Vitest unit specs (allocation engine, transfer references, session handling, admin filters, Dojah adapter, avatar validation, proxy IP) plus PostgreSQL-backed e2e suites covering duplicate/concurrent webhooks, split run uniqueness, idempotency replay, ledger invariants, transfer outcomes, concurrent wallet withdrawals, KYC gating, and schema-migration parity.
- **Recovery (`apps/api/test/recovery.e2e.ts`):** stranded payouts are reconciled; a webhook stored but never queued is processed on redelivery.
- **Web (`apps/web`):** `e2e/smoke.mjs` only checks that route files exist (and probes a running server if one is up). It is not a browser test.

Last recorded local results: typecheck 4/4, API 86/86, contracts 48/48 (see `docs/ASSESSMENT_AUDIT.md`). Jobs run inline in tests, so the real BullMQ worker is not covered, and coverage is not measured.

## Deployment

| Service | Platform | Configuration |
|---|---|---|
| Web | Vercel | Root directory `apps/web`, set `API_URL` (and optional `PROXY_SECRET`) |
| API + Worker | Render | Start command: `node dist/migrate.js && node dist/main.js` |
| Database | Neon Postgres | Migrations run automatically before API startup |
| Queue / Rate Limit | Redis | Used by BullMQ and `@nestjs/throttler` |

Configure your Paystack webhook URL to `<api-url>/webhooks/payments/paystack` (or `<web-url>/api/webhooks/payments/paystack`).

## Status, audit and known limitations

- Audit and open items: [docs/ASSESSMENT_AUDIT.md](docs/ASSESSMENT_AUDIT.md). Provider/deployment checks: [docs/PRODUCTION_VERIFICATION.md](docs/PRODUCTION_VERIFICATION.md) (not yet run on live sandboxes). Origin and changes: [docs/CONTRIBUTIONS.md](docs/CONTRIBUTIONS.md). Demo: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).
- Live demo links: none yet.
- The README previously claimed responsive testing at three widths; that has not been re-verified in this audit.

## Scope & Sandbox Notes

- All payment transfers and KYC checks run against provider test/sandbox environments; no live bank settlement occurs.
