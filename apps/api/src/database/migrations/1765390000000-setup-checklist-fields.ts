import { MigrationInterface, QueryRunner } from 'typeorm';

/** Setup checklist fields from the Figma board (D22): optional employer + monthly salary on users, accent colour on wallets. Additive only. */
export class SetupChecklistFields1765390000000 implements MigrationInterface {
  name = 'SetupChecklistFields1765390000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD "employer_name" character varying(120)`);
    await q.query(`ALTER TABLE "users" ADD "monthly_salary_kobo" bigint`);
    await q.query(`ALTER TABLE "users" ADD CONSTRAINT "CHK_users_monthly_salary" CHECK ("monthly_salary_kobo" IS NULL OR "monthly_salary_kobo" > 0)`);
    await q.query(`ALTER TABLE "wallets" ADD "color" character varying(10)`);
    await q.query(`ALTER TABLE "wallets" ADD CONSTRAINT "CHK_wallets_color" CHECK ("color" IS NULL OR "color" IN ('GREEN','BLUE','PURPLE','ORANGE','RED','YELLOW','GREY'))`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "wallets" DROP CONSTRAINT "CHK_wallets_color"`);
    await q.query(`ALTER TABLE "wallets" DROP COLUMN "color"`);
    await q.query(`ALTER TABLE "users" DROP CONSTRAINT "CHK_users_monthly_salary"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN "monthly_salary_kobo"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN "employer_name"`);
  }
}
