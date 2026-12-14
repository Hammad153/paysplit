import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive only, so the previous API version keeps working:
 * - kyc_checks.id_hash: keyed fingerprint of the ID number, so one BVN/NIN cannot verify several accounts.
 *   The partial unique index is the database backstop for the service check.
 * - support_requests: messages to support, the source of the PRD's support-contact-rate metric.
 */
export class SupportAndIdFingerprint1765570000000 implements MigrationInterface {
  name = 'SupportAndIdFingerprint1765570000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "kyc_checks" ADD "id_hash" character varying(64)`);
    await q.query(`CREATE INDEX "IDX_kyc_checks_id_hash" ON "kyc_checks" ("id_hash") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_kyc_checks_approved_id" ON "kyc_checks" ("id_hash") WHERE "status" = 'APPROVED' AND "id_hash" IS NOT NULL`);
    await q.query(
      `CREATE TABLE "support_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "category" character varying(20) NOT NULL, "message" character varying(2000) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_support_requests" PRIMARY KEY ("id"), CONSTRAINT "FK_support_requests_user" FOREIGN KEY ("user_id") REFERENCES "users"("id"), CONSTRAINT "CHK_support_category" CHECK ("category" IN ('ONBOARDING','SALARY_PAYMENTS','RULES','TRANSFERS','OTHER')))`,
    );
    await q.query(`CREATE INDEX "IDX_support_requests_user" ON "support_requests" ("user_id") `);
    await q.query(`CREATE INDEX "IDX_support_requests_created" ON "support_requests" ("created_at") `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "support_requests"`);
    await q.query(`DROP INDEX "UQ_kyc_checks_approved_id"`);
    await q.query(`DROP INDEX "IDX_kyc_checks_id_hash"`);
    await q.query(`ALTER TABLE "kyc_checks" DROP COLUMN "id_hash"`);
  }
}
