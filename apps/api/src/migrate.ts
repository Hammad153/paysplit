import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from './config/env';
import { dataSourceOptions } from './database/data-source';
import { ensureAdmin, maskEmail } from './database/ensure-admin';

/** Runs pending forward-only migrations, then syncs the admin account from the host's env. Runs before the server on deploy. */
async function main() {
  const env = loadEnv();
  const ds = new DataSource(dataSourceOptions(env.DATABASE_URL, env.DATABASE_SSL));
  await ds.initialize();
  const ran = await ds.runMigrations();
  console.log(ran.length ? `Applied: ${ran.map((m) => m.name).join(', ')}` : 'No pending migrations');
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    const action = await ensureAdmin(ds, env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
    if (action === 'refuse')
      console.error(`Admin not set up: ${maskEmail(env.ADMIN_EMAIL)} already belongs to a customer account. Use a different ADMIN_EMAIL.`);
    else console.log(`Admin ready (${action}): ${maskEmail(env.ADMIN_EMAIL)}`);
  } else console.log('ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin account synced');
  await ds.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
