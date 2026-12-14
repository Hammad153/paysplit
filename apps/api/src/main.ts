import 'reflect-metadata';
import * as Sentry from '@sentry/nestjs';
import { loadEnv } from './config/env';

async function main() {
  const env = loadEnv();
  if (env.SENTRY_DSN) Sentry.init({ dsn: env.SENTRY_DSN, environment: env.APP_ENV, tracesSampleRate: 0.1, sendDefaultPii: false });
  const { createApp } = await import('./bootstrap');
  const app = await createApp(env);
  await app.listen(env.PORT, '0.0.0.0');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
