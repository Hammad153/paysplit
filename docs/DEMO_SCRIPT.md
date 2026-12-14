# Demo script (about 4 minutes)

Prepare: deployed app, a verified demo user with a wallet ("Rent") and one beneficiary, one sandbox salary ready to send. Keep the admin console in a second tab.

1. **0:00 Problem (20s).** "Salary lands once; people split it by hand. PaySplit gives each user a dedicated account and splits every salary by rules."
2. **0:20 Sign-up and verification (40s).** Sign up, confirm email, BVN/NIN step, selfie. Say that this uses the Dojah sandbox.
3. **0:60 Collection account (20s).** Dashboard shows the dedicated account number from Paystack.
4. **1:20 Rules (60s).** Create "Rent": fixed amount to the Rent wallet, then "Mum": 10% to the beneficiary. Point at the live preview line: it shows what each rule moves on the last salary, and turns amber when a rule would be skipped or percentages pass 100%.
5. **2:20 Salary arrives (40s).** Send the sandbox pay-in. Show the notification, the automatic split run, and each item's status in the run breakdown.
6. **3:00 Payout lifecycle (30s).** Open the transfer: pending, then success. Mention that a failed or reversed payout is returned to the salary account automatically and a timeout is reconciled before any retry.
7. **3:30 Safety (20s).** Press Run Now twice quickly: the second returns the same run, nothing is paid twice. Open a receipt.
8. **3:50 Close (10s).** Ledger is double-entry in integer kobo; tests cover duplicate webhooks, concurrency and recovery.
