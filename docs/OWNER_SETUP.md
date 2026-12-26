# Owner setup

Manual steps to stand up PaySplit on free tiers (Neon, Upstash, Render, Vercel) against the Paystack test mode, Dojah sandbox and ZeptoMail. Operations and rollback live in [DEPLOYMENT.md](DEPLOYMENT.md).

**Secrets rule:** every value below goes into the Render or Vercel dashboard as an environment variable. Never commit them, paste them into chat, or write them into a file in this repo. The assessor-provided credentials (including the SMTP ones) are env vars only.

## What I need from you

- [ ] Neon project and its connection string (with `sslmode=require`)
- [ ] Upstash Redis database and its TCP `rediss://` URL
- [ ] Paystack **test** secret key (`sk_test_...`) and dedicated virtual accounts enabled on the test integration
- [ ] Dojah sandbox App ID and secret key
- [ ] ZeptoMail SMTP username and password from the assessment brief, plus a sender address on the verified domain
- [ ] Two generated secrets: `SESSION_SECRET`, `DATA_ENCRYPTION_KEY`; optionally `PROXY_SECRET`
- [ ] An admin email and a 12+ character admin password
- [ ] Render and Vercel accounts connected to the GitHub repo
- [ ] The final Render API URL and Vercel site URL (needed to register the webhook and set CORS)

## 1. Generate secrets (locally)

```bash
openssl rand -base64 48   # SESSION_SECRET
openssl rand -base64 32   # DATA_ENCRYPTION_KEY (must decode to exactly 32 bytes)
openssl rand -base64 48   # PROXY_SECRET (optional, same value on Render and Vercel)
```

Keep `DATA_ENCRYPTION_KEY` stable: changing it makes previously encrypted data unreadable.

## 2. Neon (PostgreSQL)

1. Create a project; choose the region you will also use on Render.
2. Copy the connection string from the dashboard. It must end with `?sslmode=require`.
3. This is `DATABASE_URL`. Also set `DATABASE_SSL=true` (already in `render.yaml`).
4. The pooled host (`-pooler`) and the direct host both work; use direct if migrations misbehave through the pooler.
5. Free-tier compute suspends when idle; the first query after a pause is slow. Expected.

## 3. Upstash (Redis)

1. Create a Redis database (regional is fine).
2. From the database page copy the **TCP** endpoint, not the REST URL: `rediss://default:<password>@<host>:6379`. It must start with `rediss://` (TLS). This is `REDIS_URL`.
3. Eviction: BullMQ stores job state in Redis and expects keys not to be evicted. If Upstash offers an eviction setting, turn it **off** (policy `noeviction`); with eviction on, queued jobs can be silently dropped under memory pressure. The data set here is tiny, so the memory limit is not expected to matter.
4. Free tier has a daily command limit (check the current number in the Upstash console). BullMQ polls Redis continuously while the worker runs, so an always-on worker consumes commands even when idle. If the limit is hit, queue operations fail, `/ready` returns 503, and jobs stall until the quota resets or you upgrade. Watch the usage graph during the first days.

## 4. Paystack (test mode)

1. Dashboard: switch to **Test mode**. Settings, API Keys & Webhooks: copy the **test secret key** (`sk_test_...`) into `PAYSTACK_SECRET_KEY`. Live keys are refused by the app at boot.
2. Request/enable **Dedicated Virtual Accounts** for the test integration (Paystack support or the dashboard's feature toggle, depending on account state). In test mode the bank is `test-bank` (`PAYSTACK_PREFERRED_BANK`).
3. Webhook, after Render is live: Settings, API Keys & Webhooks, test webhook URL:

   ```
   https://<API_URL>/webhooks/payments/paystack
   ```

   The route is `POST /webhooks/payments/:provider` (see `WebhooksController`). Paystack signs with the secret key (HMAC-SHA512, `x-paystack-signature`); no separate webhook secret exists.
4. Transfers fail if OTP confirmation is enabled on the integration; disable "Confirm transfers before sending" in test mode.

## 5. Dojah (sandbox)

1. Create a sandbox application in the Dojah dashboard.
2. Copy the App ID into `DOJAH_APP_ID` and the secret key into `DOJAH_SECRET_KEY`.
3. Leave `DOJAH_BASE_URL=https://sandbox.dojah.io`; any other host is refused.
4. The sandbox returns mock records for published test numbers (BVN `22222222222`, NIN `70123456789`). Real BVNs and NINs cannot be verified in this deployment. For a successful onboarding test, use an account whose name matches the provider's returned test record. Production identity verification requires Dojah live approval, live credentials, and a separate reviewed change to the sandbox-only configuration.

## 6. ZeptoMail (SMTP)

Use the SMTP credentials supplied in the assessment brief.

| Variable | Value |
|---|---|
| `MAIL_PROVIDER` | `smtp` |
| `SMTP_HOST` | `smtp.zeptomail.com` |
| `SMTP_PORT` | `465` (implicit TLS, default) or `587` |
| `SMTP_USER` | username from the brief |
| `SMTP_PASS` | password from the brief |
| `MAIL_FROM` | `PaySplit <noreply@your-verified-domain>` |

`MAIL_FROM` must be an address on the domain verified in ZeptoMail, or messages are rejected. Set all of these as env vars on Render only.

## 7. Render (API)

1. New, Blueprint, select this repo. Render reads `render.yaml` and creates `paysplit-api` (free web service, jobs run in-process with `RUN_JOBS=true`).
2. Fill every prompted variable (those marked `sync: false`), using the table below. Set `WEB_ORIGIN` to the Vercel URL (you can create the service first with a placeholder, then update it once Vercel gives you the URL, and redeploy).
3. Deploy. The start command runs migrations, syncs the admin if `ADMIN_EMAIL`/`ADMIN_PASSWORD` are set, then starts the server.
4. Verify: `curl https://<API_URL>/health` returns `{"ok":true}` and `/ready` returns `{"ok":true,"db":true,"redis":true}`.
5. Register the Paystack webhook (step 4.3).

### Admin account

The deploy-time migration step creates the admin when `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set (it refuses to hijack an existing customer account). To create or promote one manually, from your machine with the production env vars exported (never in a file in the repo):

```bash
pnpm --filter @paysplit/api seed:admin
```

This script is allowed to promote an existing account because you ran it deliberately. Admin sign-in is at `/admin/sign-in` on the web app.

## 8. Vercel (web)

1. Import the repo. Set **Root Directory** to `apps/web` and leave "Include source files outside of the Root Directory" enabled (needed for the pnpm workspace).
2. `apps/web/vercel.json` already sets the install and build commands (install from the repo root with the frozen lockfile, build with turbo filtered to the web app).
3. Environment variables (Production, and Preview if used):

   | Variable | Value |
   |---|---|
   | `API_URL` | the Render origin, e.g. `https://paysplit-api.onrender.com`, no trailing slash. Read at build time, so set it before the first build and redeploy if it changes. |
   | `PROXY_SECRET` | optional; same value as on Render |

4. Deploy, then set `WEB_ORIGIN` on Render to the Vercel origin and redeploy the API.

## Variable reference

| Variable | Where to get it | Needed by |
|---|---|---|
| `APP_ENV` | fixed: `staging` | API |
| `DATABASE_URL` | Neon connection string (`sslmode=require`) | API |
| `DATABASE_SSL` | fixed: `true` | API |
| `REDIS_URL` | Upstash TCP URL (`rediss://`) | API |
| `WEB_ORIGIN` | Vercel site origin | API |
| `SESSION_SECRET` | `openssl rand -base64 48` | API |
| `DATA_ENCRYPTION_KEY` | `openssl rand -base64 32` | API |
| `PROXY_SECRET` | `openssl rand -base64 48` (optional) | API and Web |
| `COOKIE_DOMAIN` | leave empty (optional) | API |
| `PAYMENT_PROVIDER` | fixed: `paystack` | API |
| `PAYSTACK_SECRET_KEY` | Paystack test mode, `sk_test_...` | API |
| `PAYSTACK_PREFERRED_BANK` | fixed: `test-bank` | API |
| `KYC_PROVIDER` | fixed: `dojah` | API |
| `DOJAH_APP_ID` | Dojah sandbox app | API |
| `DOJAH_SECRET_KEY` | Dojah sandbox app | API |
| `DOJAH_BASE_URL` | fixed: `https://sandbox.dojah.io` | API |
| `MAIL_PROVIDER` | fixed: `smtp` | API |
| `SMTP_HOST` | `smtp.zeptomail.com` | API |
| `SMTP_PORT` | `465` or `587` | API |
| `SMTP_USER` | assessment brief | API |
| `SMTP_PASS` | assessment brief | API |
| `MAIL_FROM` | address on the verified ZeptoMail domain | API |
| `RESEND_API_KEY` | unused with `smtp`; leave empty | API |
| `SENTRY_DSN` | Sentry project (optional) | API |
| `RUN_JOBS` | `true` (worker in the same service) | API |
| `MAX_TRANSFER_KOBO`, `DAILY_TRANSFER_LIMIT_KOBO` | defaults are fine | API |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | you choose (12+ chars) | API |
| `API_URL` | Render service origin | Web (build time) |

`DISABLE_RATE_LIMIT` exists only for the local browser test run. Never set it on Render; the API refuses to boot with it in staging or production.
| `PORT` | injected by Render | API |

## Free-tier caveats

- **Render free sleeps after about 15 minutes without traffic.** The next request is a cold start (tens of seconds). Webhooks that arrive while it is asleep are delivered after wake-up only if Paystack retries them; the boot-time and periodic sweeps (stored-but-unprocessed events, unsplit payments, unconfirmed transfers) recover what was missed.
- **Scheduled jobs do not fire while the service is asleep.** The 5/10-minute sweeps, the 08:00 (Africa/Lagos) salary reminders and the monthly summary only run while the process is up. At boot the app runs a catch-up sweep of the unsplit, event and transfer-reconciliation jobs, so money movement is eventually consistent. Cron-style reminders and summaries that fell inside a sleep window are skipped, not replayed.
- **Optional:** point an external uptime monitor (for example UptimeRobot or cron-job.org) at `https://<API_URL>/health` every 10 minutes to reduce sleeping. This is a mitigation only: free instances can still restart, hit monthly free-hour limits, or sleep on a missed ping, so it does not guarantee uninterrupted scheduling.
- **Upstash command limit** (step 3) and **Neon cold starts** (step 2) also apply.
- Everything runs against sandboxes: no real money moves.
