import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive: per-category email preferences. An empty object means every optional category is on. */
export class NotificationPrefs1765700000000 implements MigrationInterface {
  name = 'NotificationPrefs1765700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD "notification_prefs" jsonb NOT NULL DEFAULT '{}'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN "notification_prefs"`);
  }
}
