import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive only. Records which request key created a split run or a wallet withdrawal, in the same
 * transaction as the money movement. A claim left behind by a crashed request can then be reconciled
 * against real state instead of being guessed at, and the unique index is a database backstop against
 * the same key ever executing twice.
 */
export class IdempotencyRecovery1765650000000 implements MigrationInterface {
  name = 'IdempotencyRecovery1765650000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "split_runs" ADD "idempotency_key" character varying(100)`);
    await q.query(`ALTER TABLE "wallet_withdrawals" ADD "idempotency_key" character varying(100)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_split_runs_idem" ON "split_runs" ("user_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_wallet_withdrawals_idem" ON "wallet_withdrawals" ("user_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "UQ_wallet_withdrawals_idem"`);
    await q.query(`DROP INDEX "UQ_split_runs_idem"`);
    await q.query(`ALTER TABLE "wallet_withdrawals" DROP COLUMN "idempotency_key"`);
    await q.query(`ALTER TABLE "split_runs" DROP COLUMN "idempotency_key"`);
  }
}
