import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../config/env';
import { dataSourceOptions } from '../database/data-source';
import { ensureAdmin, maskEmail } from '../database/ensure-admin';

/** Manual run: creates or updates the admin, and may promote an existing account (the operator chose to). */
async function main() {
  const env = loadEnv();
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters)');
  const ds = await new DataSource(dataSourceOptions(env.DATABASE_URL, env.DATABASE_SSL)).initialize();
  const action = await ensureAdmin(ds, env.ADMIN_EMAIL, env.ADMIN_PASSWORD, true);
  console.log(`Admin ready (${action}): ${maskEmail(env.ADMIN_EMAIL)}`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
