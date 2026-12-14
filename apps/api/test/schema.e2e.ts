import { DataSource } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { dataSourceOptions } from '../src/database/data-source';
import { TEST_DB_URL } from './helpers/app';

/** A throwaway database built only from the migration files, so leftovers from other runs cannot hide drift. */
const SCHEMA_DB = 'paysplit_schema_test';

async function freshMigratedDatabase(): Promise<DataSource> {
  const admin = new DataSource({ type: 'postgres', url: TEST_DB_URL.replace(/\/[^/]+$/, '/postgres') });
  await admin.initialize();
  await admin.query(`DROP DATABASE IF EXISTS "${SCHEMA_DB}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${SCHEMA_DB}"`);
  await admin.destroy();
  const ds = new DataSource(dataSourceOptions(TEST_DB_URL.replace(/\/[^/]+$/, `/${SCHEMA_DB}`), false));
  await ds.initialize();
  await ds.runMigrations();
  return ds;
}

describe('migrations match the entities', () => {
  it('a database built only from the migration files needs no further schema change', async () => {
    const ds = await freshMigratedDatabase();
    try {
      const sql = await ds.driver.createSchemaBuilder().log();
      // The database deliberately holds more than the entities describe: CHECK constraints, foreign keys and
      // partial/composite indexes written by hand in the migrations, plus the local-only demo columns. TypeORM
      // would drop those. Anything else (a missing table, column, type or entity index) is real drift.
      const intended = [
        /^ALTER TABLE "\w+" DROP CONSTRAINT "(CHK|FK)_\w+"$/,
        /^DROP INDEX "public"\."(IDX_users_demo_group|UQ_rule_destination_live|IDX_ltx_user_created|IDX_transfers_status_check|UQ_kyc_checks_approved_id)"$/,
        /^ALTER TABLE "users" DROP COLUMN "(is_demo|demo_group)"$/,
      ];
      const drift = sql.upQueries.map((q) => q.query.trim()).filter((q) => !intended.some((re) => re.test(q)));
      expect(drift).toEqual([]);
    } finally {
      await ds.destroy();
    }
  }, 120_000);
});
