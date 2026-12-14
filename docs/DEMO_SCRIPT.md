# Demo script (about 4 minutes)

Every step below is covered by the Playwright suite against **local adapters**. Steps marked (live) only work once the owner has configured Paystack, Dojah and SMTP sandboxes (`docs/OWNER_SETUP.md`); do not present them as working until `docs/PRODUCTION_VERIFICATION.md` records them. Say clearly which mode you are in.

Prepare: a running app, a verified demo user with the salary account provisioned, the admin console in a second tab.

1. **0:00 Problem (20s).** "Salary lands once; people split it by hand. PaySplit gives each user a dedicated account and splits every salary by rules."
2. **0:20 Sign-up (30s).** Name, email, password and confirmation on one form; show the password rules rejecting a weak or mismatched password; enter the emailed code. (live: the code arrives by SMTP.)
3. **0:50 Verification and account (30s).** Identity and selfie checks unlock rules; the dashboard shows the dedicated account number. (live: Dojah sandbox and a Paystack test account; locally both are simulated.)
4. **1:20 Wallets and rules (50s).** Create a wallet with a description and target; add a percentage rule and a fixed rule. Point at the plan preview: priority order, what each rule moves on the last salary, "Will run" or "Skipped: not enough left", and the remainder staying in the salary account. Show the "Next expected split" date and the All / Active / Paused / Draft filter.
5. **2:10 Salary arrives (40s).** Local: send the admin test pay-in and say it is an internal simulated credit, **not** a provider payment. (live: send the sandbox pay-in through Paystack.) Show the notification, the split run, and the run breakdown with per-rule status.
6. **2:50 Transactions (40s).** Filter by status and dates; show the totals strip (only successful rows count; pending and failed are reported separately); download the CSV and PDF statement; open a successful transaction and its receipt. Beneficiary account numbers are masked, with an audited reveal.
7. **3:30 Safety (20s).** Run Now twice quickly: the same run comes back, nothing is paid twice. Another user's wallet ids return 404.
8. **3:50 Close (10s).** Double-entry ledger in integer kobo; tests cover duplicate webhooks, concurrency, crash recovery, a real queue worker and the browser flows.
