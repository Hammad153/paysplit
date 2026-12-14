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
| `pnpm build` (contracts, api, web) | 3/3 successful, 2m35s. The web build retried Google font downloads several times before succeeding, so it needs outbound network to Google Fonts | 3/3 successful, exit 0 |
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
| Argon2 password hashing, AES-256-GCM for ID numbers | Implemented, **unverified** beyond unit coverage | `crypto.ts` |
| BVN/NIN lookup and liveness via Dojah | **Not verified live** | `dojah.provider.ts` has only mocked unit tests |
| Paystack dedicated-account provisioning and funding | **Not verified live** | no sandbox run |
| Real email delivery (SMTP / Resend) | **Not verified live**; SMTP adapter implemented, config validated | `env.spec.ts` |
| BullMQ scheduling and recovery | **Verified** with a real worker against Redis | `test/queue.e2e.ts`, `event-recovery.e2e.ts` |
| Receipts and statements (PDF/CSV) | **Verified** locally | `statements.e2e`; Playwright downloads a CSV, a PDF and a receipt |
| Responsive UI | **Verified** for the covered flows at 390, 768 and 1440 px (no horizontal overflow, flows complete) | Playwright, 15/15. Accessibility was not audited with axe or a screen reader; fidelity to Figma is unchecked |
| Admin console | Partly verified (admin-ops e2e) | |

## 3b. Official requirement matrix (PRD v1.2, FR-01 to FR-33)

Source: the assessor's PRD, brief and scope documents (read from the shared Google Docs; the Figma file returned HTTP 403, so visual fidelity is **not** checked against it). The PRD sets no numeric test-coverage target; 80% in the earlier draft came from the author's own engineering rules. Statuses: **Done** (implemented and covered by an automated test), **Done, local only** (works against local adapters; live provider behaviour unverified), **Partial**, **Gap**. "Not re-verified" means the status rests on a code review, not on a test run in this session.

| FR | Requirement (priority) | Status | Where / evidence | Remaining gap |
|---|---|---|---|---|
| 01 | Register with name, email, password, confirm; verify email by code (Must) | **Done** | `registerSchema`, `auth.service.register`, sign-up page; `auth-security.e2e` (3 new tests), contracts schema tests, Playwright `auth.spec` | Verification is by 6-digit code only (the PRD allows link or code) |
| 02 | Dashboard access and onboarding continuation (Must) | Done, local only | `onboarding.controller`, onboarding panel, setup checklist | Not re-verified beyond Playwright smoke |
| 03 | Profile and country (Must) | **Partial** | `me/profile`, profile schema | Country fixed to NG (PRD launches in Nigeria only); no international path |
| 04 | Regional identity verification and liveness (Must) | Done, local only | `kyc.service`, `dojah.provider` (sandbox host enforced), kyc-hardening e2e | No BVN/NIN OTP step; no provider KYC webhook; live Dojah sandbox unverified |
| 05 | Verification status display (Must) | Done | `KycStatus`, status panels | `REVERIFICATION_REQUIRED` is never produced by product code |
| 06 | Enforce verification and eligibility (Must) | **Done** | `kyc-gate.ts`; e2e KYC gate tests | |
| 07 | Dedicated salary collection account (Must) | Done, local only | `account.service`, Paystack DVA adapter; assignment race fixed (`event-recovery.e2e`) | Live Paystack DVA creation unverified (see `PAYMENT_PROVIDER_ASSESSMENT.md`) |
| 08 | Expected salary date; awaited state (Must) | **Done** | `salaryCycle()` (contracts tests), dashboard chip, Split page "Next expected split" | |
| 09 | Create and manage wallets, optional description and target (Must) | **Done** | `destinations.service`, wallet modal now has the description field; "Save" and "Create Rule" | Deleting a wallet with pending transactions is not specifically blocked (non-zero balance is) |
| 10 | Wallet details and activity (Must) | Done, not re-verified | wallet detail screen, ledger panel scoped by wallet | |
| 11 | Wallet to salary account (Should) | **Done** | `withdrawToSalary`, idempotency recovery tests | |
| 12 | Add and manage beneficiaries (Must) | Done, local only | `resolve`, `createBeneficiary`; name resolution via provider | |
| 13 | Beneficiary details, masked by default (Must) | **Done** | masked in every API response, audited reveal endpoint (`beneficiary-masking.e2e`) | Detail page links the rule but a dedicated "recent transfers" list is shown via the scoped ledger only |
| 14 | Create a split rule (Must) | **Done** | `ruleSchema`, rules screen | |
| 15 | Allocation and priority (Must) | **Done** | `allocate.ts`; shared `previewPlan` with a parity test against the server | |
| 16 | Review and activate a split rule (Must) | **Done** | New rules open a review dialog (name, destination, category, method, value, priority) with Edit, Save as draft and Confirm and activate; an unverified user is told why activation is blocked; a draft moves no money. Playwright `closure.spec` | Resuming a paused rule uses the existing confirm dialog |
| 17 | View and manage rules; All/Active/Paused/Draft (Must) | **Done** | Draft filter; rule detail with configuration and paginated execution history (`GET /rules/:id/executions`, survives deletion); edit, pause, resume, delete. `final-closure.e2e`, Playwright | Reconfiguring a rule from the destination detail view is not built |
| 18 | Automatic and manual splits (Must) | **Done** | `split.service`; `money-safety.e2e`, `queue.e2e` (real worker) | |
| 19 | Insufficient funds and remainder (Must) | **Done** | skipped rules store the amount left at their turn and say why (`statements.e2e`) | |
| 20 | Split execution history and details (Must) | **Done** | history shows wallets, beneficiaries and remainder per run; run detail shows requested/priority/status/reason | Related receipts are reached through the transaction list, not from the run page |
| 21 | Dashboard (Must) | **Done** | Adds all-time total salary received and total successfully allocated, from `salary_payments` and successful run items (`final-closure.e2e`). Total received includes admin test credits, because they are in the user's ledger | |
| 22 | Transaction history, filters, search, statements CSV/PDF (Must) | **Done** | status and date filters, search, kind tabs, CSV and PDF with totals (`statements.e2e`) | Wallet/beneficiary filter exists in the API and on scoped pages, not on the central filter bar |
| 23 | Transaction details, receipts, statement totals (Must) | **Done** | receipts for successful transactions only, totals reconciled in SQL, transfer reference shown, pending states not shown as failures | No provider-side reference beyond our transfer reference |
| 24 | Notification preferences (Must) | **Done** (email only) | Per-category switches for seven optional categories plus the master switch; welcome, verification result, sign-in and failed-transfer notices always send and are shown as such (`final-closure.e2e`, Playwright) | Push and SMS are out of scope; no per-channel matrix |
| 25 | Profile, salary account and settings (Must) | **Partial** | Replacing an existing phone number needs the current password and is audited (`profile.phone_changed`); salary-day note explains impact; the rest was already there | Account closure is not implemented (PRD: follows policy and preserves records); no re-auth for salary figures, which are not security-sensitive |
| 26 | Protect data, enforce access (Must) | **Done** | ownership checks (Playwright cross-user test, `money-safety.e2e`), masked numbers, encrypted ID numbers | |
| 27 | Double-entry ledger (Must) | **Done** | `ledger.service`; range and balance tests (`ledger.service.spec`) | |
| 28 | No duplicate execution; failed transfers handled (Must) | **Done** | event dedup and sweep, idempotency recovery, transfer reconciliation | Real provider behaviour unverified |
| 29 | Admin authentication (Must) | Done, not re-verified | admin sign-in, role guard (`admin-ops.e2e`) | No MFA (bonus) |
| 30 | Platform users and details (Must) | **Done** | Dashboard shows total, verified, unverified, pending-review and confirmed salary totals; read-only paginated audit log at `/admin/audit` (`GET /admin/audit-logs`) | Audit log is search-only, no date filter |
| 31 | Salary transactions and destination configuration (Must) | **Done** | Payments list filters by user search, date range and split status (`final-closure.e2e`, `admin-filters.spec`, Playwright) | Filtering is by split status; a salary receipt itself has no status |
| 32 | Admin pay-in and run inspection (Must) | **Partial** | verified users only, rules reviewed with a plan preview before sending, runs list | The pay-in is a **simulated** `ADMIN_TEST` credit through our event pipeline, not a call to the payment provider. The PRD wants it "through the payment provider". With Paystack this needs the dashboard/demo-bank funding path, which is unverified |
| 33 | Admin profile and settings (Must) | Done, not re-verified | admin settings page | |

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
