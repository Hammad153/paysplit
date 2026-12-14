# Contributions and origin

## Starting codebase

This submission started from an existing PaySplit implementation received from another developer as a reference. It is a pnpm/Turborepo monorepo (NestJS 11 API, Next.js 15 web app, shared Zod contracts) and was imported as a single commit, `cea3ab7` ("init from my local repo").

**To be completed by the submitter before submission (the repository does not record these facts):**

- Original author / source: `<name and link>`
- Licence or written permission to reuse: `<licence name, or where permission was given and on what date>`
- Whether the assessor was told the code started from a reference: `<yes/no, how>`

Git history has not been rewritten. The baseline commit above is unchanged and everything below is a separate commit on `feature/assessment-audit-hardening`.

## What this branch changed

| Commit | Change | Evidence |
|---|---|---|
| `chore: add .gitignore` | The repo had no `.gitignore`; env files and build output could have been committed | `git status` clean after builds |
| `fix: recover stranded payouts and unprocessed webhook redeliveries` | A payout claimed by a worker that then died was never reconciled; a webhook stored but never queued was dropped on redelivery. Both fixed | `apps/api/test/recovery.e2e.ts` (4 tests, 3 failed before the fix) |
| `feat: live allocation preview in the split-rule form` | `previewRule` in `@paysplit/contracts`, shared rounding with the server; warning line in the rule modal; the web app's duplicate percentage formula now uses `percentOf` | `packages/contracts/src/rule-preview.test.ts` (9 tests) |
| `docs: ...` | `docs/ASSESSMENT_AUDIT.md`, this file, production verification record, README and tool-choice corrections | |

Later commits on the same branch (`git log cea3ab7..HEAD` is the authoritative list):

| Area | Change |
|---|---|
| Recovery and correctness | event sweep, idempotency recovery, assignment race, stable event keys, ledger safe-integer check |
| Sandbox safety | live keys refused, deployed environments require sandbox settings, SMTP adapter, log and Sentry scrubbing |
| Real queue test | BullMQ and Redis integration suite, fail-fast producer during a Redis outage |
| Product | statement totals and filters, masked beneficiary numbers with audited reveal, salary-cycle status, plan preview, receipts only for successful transfers, richer split history, password at registration (FR-01), wallet description, Draft rule filter, rule review step, per-rule history, dashboard totals, per-category notifications, password-gated phone change, admin audit log and payment filters |
| Tooling | ESLint, Prettier config, coverage, CI workflow, Render and Vercel config, Playwright acceptance tests, self-hosted fonts |
| Docs | requirement matrix, provider assessment, owner setup, deployment, production verification |

Everything else (ledger, split engine, auth core, admin console, most of the UI) is from the starting codebase.

## What is not yet done

See `docs/ASSESSMENT_AUDIT.md` section 4 (open items) and `docs/PRODUCTION_VERIFICATION.md`.
