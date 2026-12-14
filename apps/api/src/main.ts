import 'reflect-metadata';
import * as Sentry from '@sentry/nestjs';
import { loadEnv } from './config/env';

async function main() {
  const env = loadEnv();
  if (env.SENTRY_DSN)
    Sentry.init({
      dsn: env.SENTRY_DSN,
      environment: env.APP_ENV,
      tracesSampleRate: 0.1,
      sendDefaultPii: false,
      // Never ship credentials, cookies or request bodies (passwords, ID numbers, selfies) to the error tracker.
      beforeSend(event) {
        if (event.request) {
          delete event.request.cookies;
          delete event.request.data;
          if (event.request.headers) for (const h of ['cookie', 'authorization', 'x-paystack-signature', 'x-paysplit-proxy-secret']) delete event.request.headers[h];
        }
        return event;
      },
    });
  const { createApp } = await import('./bootstrap');
  const app = await createApp(env);
  await app.listen(env.PORT, '0.0.0.0');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
