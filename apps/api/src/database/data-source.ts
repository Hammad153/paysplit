import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { ENTITIES } from '../entities';
import { InitialSchema1765280000000 } from './migrations/1765280000000-initial-schema';
import { SetupChecklistFields1765390000000 } from './migrations/1765390000000-setup-checklist-fields';
import { UserAvatar1765480000000 } from './migrations/1765480000000-user-avatar';
import { SupportAndIdFingerprint1765570000000 } from './migrations/1765570000000-support-and-id-fingerprint';
import { IdempotencyRecovery1765650000000 } from './migrations/1765650000000-idempotency-recovery';
import { NotificationPrefs1765700000000 } from './migrations/1765700000000-notification-prefs';

export const MIGRATIONS = [
  InitialSchema1765280000000,
  SetupChecklistFields1765390000000,
  UserAvatar1765480000000,
  SupportAndIdFingerprint1765570000000,
  IdempotencyRecovery1765650000000,
  NotificationPrefs1765700000000,
];

const DEFAULT_LOCAL_DB_URL = 'postgres://paysplit:paysplit@localhost:55440/paysplit';

export function dataSourceOptions(databaseUrl: string, useSsl: boolean): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    ssl: useSsl ? { rejectUnauthorized: true } : false,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    migrationsTransactionMode: 'each',
    extra: { max: 10 },
  };
}

export default new DataSource(
  dataSourceOptions(process.env.DATABASE_URL ?? DEFAULT_LOCAL_DB_URL, process.env.DATABASE_SSL === 'true'),
);
