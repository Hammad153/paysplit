# PaySplit — Assessment Audit

Audit date: 2026-12-14. Branch: `feature/assessment-audit-hardening`. Baseline commit: `cea3ab7`.

## 0. Scope and honesty notes

- **The role brief, PRD and Figma files are not in this repository.** The requirement table below is checked against what the code and README claim, plus requirement IDs quoted in code comments (for example `FR-18`, `scope §5`). It must be re-checked line by line against the real brief before submission.
- **No provider credentials were available** (Paystack, Dojah, Resend, Neon, Render, Vercel). Nothing in the "live sandbox" category was exercised. Those items are marked **Not verified** and are not claimed anywhere else in this repo.
- "Verified" means a command was run and its result recorded in section 2, or an automated test exercises the behaviour against a real PostgreSQL. Code that merely exists is marked **Unverified**.
- Origin: the repo was supplied as a reference implementation. See `docs/CONTRIBUTIONS.md`.

## 1. Environment

Node v22.23.5, pnpm 10.33.0, Docker 29.1.3. PostgreSQL 16 and Redis 7 started with `docker compose up -d` (ports 55440 and 6390).

## 2. Commands run (exact results)

| Command | Baseline (`cea3ab7`) | After this branch |
|---|---|---|
| `pnpm install --frozen-lockfile` | OK. Warning: build scripts of `@scarf/scarf` and `msgpackr-extract` were ignored (not approved) | same |
| `pnpm typecheck` (turbo, 4 tasks) | 4/4 successful | 4/4 successful |
| `pnpm lint` | **Not run as a separate check**: `lint` is an alias for `tsc --noEmit`. There is no ESLint or Prettier config | unchanged |
| `packages/contracts` `pnpm test` | 39/39 passed | 48/48 passed |
| `apps/api` `pnpm test` (unit plus e2e on PostgreSQL) | 81/82. **1 failure**: `money-safety.e2e.ts` "priority ties are resolved by creation time". Re-run alone: pass. Re-run of the whole file: 24/24. Not reproduced; cause unknown. The test needs 40 random UUIDs to all sort the wrong way to fail, so a harness or timing cause is more likely than a product defect. Treat as unexplained | 86/86 passed (15 files) |
| `pnpm build` (contracts, api, web) | 3/3 successful, 2m35s. The web build retried Google font downloads several times before succeeding, so it needs outbound network to Google Fonts | see `docs/PRODUCTION_VERIFICATION.md` |
| `apps/web` `pnpm test` | Not meaningful: it only checks that route files exist and **passes silently when no server is running** unless `E2E_REQUIRE_SERVER=1` | unchanged |

Coverage was not measured: no coverage tool is configured, so the 80% target is **unknown**.

## 3. Requirement compliance (against README claims and code)

| Area | Status | Evidence |
|---|---|---|
| Integer-kobo money, deterministic floor rounding | **Verified** | `contracts/money.ts`, `allocate.ts`; unit tests; e2e "100,001 kobo with 3 x 33.33%" |
| Double-entry ledger, balanced postings, no negative user balances | **Verified** | `ledger.service.ts`; e2e ledger-invariant tests after all scenarios |
| Duplicate / concurrent incoming webhooks | **Verified** | unique `(provider, event_key)`; e2e duplicate and concurrent delivery; new 5x concurrent test |
| One split run per salary payment | **Verified** | unique index plus per-user salary row lock; e2e |
| Idempotency-Key on run-now and withdraw, including different payload | **Verified** (withdraw includes the amount in the key scope and returns 422 on reuse) | `idempotency.ts`; e2e |
| Transfer success, pending, failure, reversal, timeout | **Verified against a fake provider only** | e2e transfer-outcome suite. Real Paystack behaviour is untested |
| Server-side KYC and ownership gating | **Verified** | `kyc-gate.ts`; e2e KYC gate tests |
| Webhook HMAC-SHA512 on raw body | **Verified** by e2e with the real verifier | `paystack.provider.ts` |
| Session security (httpOnly cookie, CSRF header, server session rows, lockout) | **Verified** partly | auth-security e2e; CSP and headers in `next.config.ts` |
| BCrypt-class password hashing, AES-256-GCM for ID numbers | Implemented, **unverified** beyond unit coverage | `crypto.ts` |
| BVN/NIN lookup and liveness via Dojah | **Not verified live** | `dojah.provider.ts` has only mocked unit tests |
| Paystack dedicated-account provisioning and funding | **Not verified live** | no sandbox run |
| Real email delivery (Resend) | **Not verified live** | |
| BullMQ scheduling and recovery | Partly verified: jobs run **inline** in tests, so the real worker, schedulers and retries are untested | `jobs.service.ts` |
| Receipts and statements (PDF/CSV) | Implemented, **unverified** | no tests found |
| Responsive UI, accessibility | **Unverified**: no browser run in this audit | README claims 390/768/1280 testing |
| Admin console | Partly verified (admin-ops e2e) | |

## 4. Defects found

### Fixed on this branch (each with a failing test first)

1. **P1 — Payout stranded forever after a worker crash.** `send()` set `PROCESSING` without a `next_check_at`, and reconciliation only selected rows with `next_check_at < now`, which never matches NULL. A crash or provider-call exception after the claim left money in clearing with no automatic recovery. Fix: the claim sets `next_check_at = now() + 2 min`, and reconcile also picks up `PROCESSING` rows with NULL check time older than 5 minutes. Safe against double payment because the provider reference is the idempotency key and `not_found` is the only path that re-sends.
2. **P1 — Lost salary credit on webhook redelivery.** `store()` returned silently for a duplicate event key without re-queuing it. If Redis was down on the first delivery, the event was stored but never processed, and Paystack's retry was answered with 200 and dropped. Fix: a redelivery of an unprocessed event re-enqueues it. Processing already claims the event atomically, so this cannot book twice (new test: 5 concurrent identical deliveries book once).
3. **P0 (repo hygiene) — No `.gitignore`.** `.env` files, `node_modules`, build output and `*.tsbuildinfo` could have been committed. Added.
4. **UX/correctness — no feedback before saving a rule.** The rule form gave no preview and the web app kept its own copy of the percentage formula. Added `previewRule` to `@paysplit/contracts` (9 tests) using the same `percentOf` as the server, and a live status line in the rule modal that warns on skipped rules and on percentages above 100%.

### Open

**P0 (cannot submit without):**
- Live sandbox validation of every provider flow (section 3). Needs the submitter's own Paystack, Dojah and Resend keys.
- Deployment on the submitter's own accounts (Neon, Render, Vercel) and the verification record in `docs/PRODUCTION_VERIFICATION.md`.
- Confirm origin, licence and permission to reuse (`docs/CONTRIBUTIONS.md`) and compare against the real brief.

**P1:**
- Run the real BullMQ worker against Redis in at least one test (restart mid-job, scheduler registration).
- A sweep for `provider_events` that were stored but never processed (the redelivery fix depends on the provider retrying).
- `collection_account.assigned` can arrive before `provider_customer_code` is saved and then updates zero rows, leaving the account `PENDING` until the user re-requests it.
- A `collection.received` event for an unknown customer is marked processed with an error and never retried.
- Idempotency keys have no expiry: a crash between claim and completion leaves the key `IN_PROGRESS` (409) forever.
- Web smoke test is vacuous; add a Playwright flow for sign-up, rule creation and run-now.

**P2:**
- No ESLint/Prettier; `lint` is only a type check. No coverage reporting.
- `dvafail` webhook event keys use `Date.now()`, so duplicates are not deduplicated (harmless).
- Ledger lock order depends on posting order; a deadlock between two concurrent operations on the same user is theoretically possible. Not observed.
- README references `.github/screenshots/*`, which are not in the repo.
- Paystack webhook source-IP allowlisting is not used (HMAC is).

## 5. Security and financial-correctness summary

No hardcoded secrets were found in tracked files (`.env.example` files hold empty values). Environment validation refuses `noop`/`log` providers in production, and the admin test pay-in is refused in production and with live keys. The two payout and webhook recovery gaps above were the material financial risks found; both are now covered by tests. Real provider behaviour (4xx classification, duplicate-reference responses, OTP-enabled transfers) remains unverified.

## 6. Deployment blockers

- No provider credentials or hosting accounts available to this audit.
- Web build needs network access to Google Fonts.
- Free-tier hosts that sleep delay webhook handling; the boot-time sweeps exist but are untested.
