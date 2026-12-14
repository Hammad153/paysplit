# Deployment

How the deployed system fits together and how to operate it. First-time account setup, secrets and the full variable table are in [OWNER_SETUP.md](OWNER_SETUP.md).

## Architecture

```
Browser ──► Vercel (apps/web, Next.js 15)
              │  /api/*  rewrite + middleware (adds visitor IP and PROXY_SECRET)
              ▼
            Render web service (apps/api, NestJS 11)
              ├─ BullMQ worker + schedulers in-process (RUN_JOBS=true)
              ├─► Neon PostgreSQL   (DATABASE_URL, TLS)
              ├─► Upstash Redis     (REDIS_URL, rediss://)
              ├─► Paystack (test), Dojah (sandbox), ZeptoMail (SMTP)
Paystack ──► POST <API_URL>/webhooks/payments/paystack
```

The browser only talks to the Vercel origin; `/api/*` is proxied, so the session cookie is first-party and httpOnly. The Paystack webhook goes straight to the Render URL, not through Vercel.

Config files: [`render.yaml`](../render.yaml) (API blueprint), [`apps/web/vercel.json`](../apps/web/vercel.json) (web build), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (CI).

## Health and readiness

| Endpoint | Meaning | Use |
|---|---|---|
| `GET /health` | process is up (`{"ok":true}`) | Render health check, uptime pings |
| `GET /ready` | Postgres and Redis reachable; 503 with `db`/`redis` flags otherwise | manual checks after deploys; diagnosing outages |

Swagger docs are at `/docs`. Startup logs `worker started` when the BullMQ worker and schedulers are running.

## Migrations

Forward-only, run by the app's migrate script (`apps/api/src/migrate.ts`), which then syncs the admin account if `ADMIN_EMAIL`/`ADMIN_PASSWORD` are set.

- **Deploys:** the Render start command is `pnpm --filter @paysplit/api start:prod` (`node dist/migrate.js && node dist/main.js`), so pending migrations apply on every boot. On a paid plan move it to `preDeployCommand` (see `render.yaml`).
- **Manual:** with production env vars exported, `pnpm --filter @paysplit/api db:migrate` (builds, then migrates).
- **Locally:** `docker compose up -d`, then `pnpm --filter @paysplit/api db:migrate`.

New migrations must be added to `MIGRATIONS` in `apps/api/src/database/data-source.ts`; `test/schema.e2e.ts` fails if migrations and entities drift.

## Webhook registration

Register `https://<API_URL>/webhooks/payments/paystack` in the Paystack dashboard (test mode). Requests are verified by HMAC-SHA512 on the raw body using `PAYSTACK_SECRET_KEY`; a bad signature is rejected, and duplicate events are deduplicated. Events stored but not yet processed are recovered by the periodic sweep.

## Rollback

- **API code:** in Render, Events, pick a previous successful deploy, Rollback (or redeploy an earlier commit). Because migrations are forward-only and run at boot, an older build runs against the newer schema. Keep schema changes backward compatible (add columns/tables first, remove in a later release) so a code rollback is safe.
- **Bad migration:** there are no down-migrations. Fix forward with a new migration; for data damage restore from a Neon point-in-time restore or branch, then repoint `DATABASE_URL`.
- **Web:** in Vercel, Deployments, promote a previous deployment.
- **Secrets:** rotating `SESSION_SECRET` signs everyone out. Do not rotate `DATA_ENCRYPTION_KEY` without a re-encryption plan.

## Troubleshooting

- Boot fails with `Invalid environment configuration`: the log lists each bad variable; common causes are a non-`sk_test_` Paystack key, a missing SMTP variable, or a malformed URL.
- `/ready` returns 503: check which of `db` or `redis` is false (Neon paused or credentials, Upstash quota).
- Web calls return 502 or hit localhost: `API_URL` was not set at build time; set it in Vercel and redeploy.
- Free-tier sleep and scheduling limits: see the caveats in [OWNER_SETUP.md](OWNER_SETUP.md).
