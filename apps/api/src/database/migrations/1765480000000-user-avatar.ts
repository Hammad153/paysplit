import { MigrationInterface, QueryRunner } from 'typeorm';

/** Profile photo taken from the onboarding selfie: a small thumbnail only (never the full selfie). Additive only. */
export class UserAvatar1765480000000 implements MigrationInterface {
  name = 'UserAvatar1765480000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD "avatar_jpeg" bytea`);
    await q.query(`ALTER TABLE "users" ADD "avatar_updated_at" TIMESTAMP WITH TIME ZONE`);
    await q.query(`ALTER TABLE "users" ADD CONSTRAINT "CHK_users_avatar_size" CHECK ("avatar_jpeg" IS NULL OR octet_length("avatar_jpeg") <= 60000)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP CONSTRAINT "CHK_users_avatar_size"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN "avatar_updated_at"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN "avatar_jpeg"`);
  }
}
