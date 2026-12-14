# PaySplit — Tool-Choice Writeup

> Status: sections 1–4 describe tools that are in the code and were exercised locally (typecheck, build, tests against PostgreSQL and Redis in Docker). Third-party providers (Paystack, Dojah, SMTP/Resend) are integrated but **not yet validated against live sandboxes**, and the hosting platforms in section 5 are the intended targets: **nothing is deployed yet**. See `docs/PRODUCTION_VERIFICATION.md` for what has actually been checked. The codebase started from a reference implementation; see `docs/CONTRIBUTIONS.md`.

This document explains the languages, frameworks, data stores, third-party sandboxes, and hosting platforms chosen for PaySplit, along with the reasoning and trade-offs for each.

## 1. Monorepo, Language & Validation

- **TypeScript (5.8) across the full stack + `pnpm` (10) + Turborepo (2.5):**
  Sharing a single language across backend, frontend, and contracts eliminates serialization mismatches and context switching. `pnpm` workspaces keep dependencies strict and fast, while Turborepo orchestrates `build`, `typecheck`, `lint`, and `test` across packages.
- **Shared Contracts with Zod (`packages/contracts`):**
  Request/response schemas, enums, date utilities, and integer-kobo money helpers live in `@paysplit/contracts`. Both NestJS validation pipes (`ZodPipe`), Next.js forms, and the generated OpenAPI schema (`z.toJSONSchema` in `apps/api/src/bootstrap.ts`) derive from the same Zod definitions so API validation, frontend types, and `/docs` cannot drift.

## 2. Backend Architecture & Data Layer

- **NestJS 11 (Express) + TypeORM (0.3):**
  NestJS provides a modular dependency-injection structure that cleanly separates domain modules (`auth`, `onboarding`, `destinations`, `splits`, `activity`, `admin`, `support`) from infrastructure (`core/`, `providers/`). TypeORM with explicit forward-only SQL migrations (`apps/api/src/database/migrations/`) gives full control over transactional locking, `bigint` kobo columns, unique constraints, and double-entry ledger invariants.
- **PostgreSQL 16 (Neon in production, Docker locally):**
  A relational ACID database is essential for financial correctness: serializable/transactional double-entry ledger postings, idempotency key claiming (`onceForKey`), unique provider event deduplication, and one-split-run-per-salary-payment guarantees. Neon offers a generous free tier with standard Postgres compatibility.
- **Redis 7 + BullMQ (5.56):**
  Background jobs—processing Paystack webhooks, dispatching bank transfers with exponential backoff, reconciling `UNCONFIRMED` transfers, sweeping unsplit salaries, and sending scheduled salary reminders/monthly summaries—require durable retries, dead-letter visibility, and cron scheduling. BullMQ on Redis handles this reliably and also backs `@nestjs/throttler` rate limiting.

## 3. Frontend Architecture

- **Next.js 15 (App Router) + React 19 + Tailwind CSS 4:**
  App Router enables server-side proxying (`/api/*`) so the browser never directly handles or stores raw API session tokens—sessions stay in `httpOnly` cookies (`ps_session`). Fonts are self-hosted (OFL) so builds do not depend on Google Fonts. Tailwind CSS 4 allows rapid, consistent implementation of the Figma design system with minimal CSS overhead.
- **SWR + Recharts + Lucide React:**
  SWR handles client-side data fetching, caching, and revalidation cleanly; Recharts powers dashboard/admin visualizations; Lucide React provides crisp, lightweight iconography.

## 4. Third-Party Sandboxes & Security

All third-party integrations sit behind provider-agnostic interfaces in `apps/api/src/providers/ports.ts` (`PaymentProvider`, `VerificationProvider`, `MailProvider`) with a region router (`ProvidersService`) and `noop`/`log` adapters for local development.

- **Payments — Paystack (Test Mode):**
  Supports Nigerian Dedicated Virtual Accounts (DVAs) for salary collection, bank account resolution, transfer recipients, outbound transfers, and HMAC-SHA512 signed webhooks—with a free test sandbox that requires no real money movement.
- **KYC — Dojah (Sandbox):**
  Provides Nigerian BVN/NIN identity lookup plus selfie liveness and face-match APIs in a free sandbox (`sandbox.dojah.io`), matching the regional Nigerian KYC requirement.
- **Transactional Email — SMTP (ZeptoMail) or Resend:**
  The mail port has an SMTP adapter (nodemailer) so the assessor-provided ZeptoMail relay can be used purely through environment variables, plus a Resend adapter and a `log` fallback locally. Verification codes, password resets, receipts and summaries go through it. No credentials live in the repository.
- **Security & Observability:**
  - **Argon2 (`@node-rs/argon2`)** for password hashing and **AES-256-GCM** (`DATA_ENCRYPTION_KEY`) for encrypting sensitive identity numbers at rest.
  - **Helmet + CSRF header (`X-Requested-With: paysplit`) + `@nestjs/throttler`** for transport, CSRF, and abuse protection.
  - **PDFKit** for server-generated transaction receipts and account statements (`csv` / `pdf`) without heavy headless-browser dependencies.
  - **Pino (`nestjs-pino`) + Sentry (`@sentry/nestjs`)** for structured JSON logging and error tracking.
- **Testing — Vitest (3.2), Supertest, Playwright:**
  Playwright drives the real UI at 390, 768 and 1440 px against a locally built API and web app with local adapters; ESLint and Prettier config plus a GitHub Actions workflow run typecheck, lint, tests and build.
  
  Fast TypeScript execution for both unit tests (allocation math, transfer references, webhook verification, env validation) and e2e tests against a real PostgreSQL instance.

## 5. Hosting (intended targets, free tiers; not yet deployed)

- **Web:** Vercel (zero-config Next.js 15 hosting).
- **API & BullMQ Worker:** Render (runs `node dist/migrate.js && node dist/main.js`, with boot-time sweeps to catch up after free-tier sleep).
- **Database:** Neon Serverless Postgres.
- **Queue/Cache:** Managed Redis (free tier).
