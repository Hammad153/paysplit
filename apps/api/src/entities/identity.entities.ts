import type { IdType, KycStatus, NotificationKind, Role } from '@paysplit/contracts';
import { Column, Entity, Index } from 'typeorm';
import { bigintToNumber } from '../common/money.transformer';
import { BaseEntity } from './base';

@Entity('users')
export class User extends BaseEntity {
  @Index({ unique: true }) @Column({ type: 'varchar', length: 254 }) email: string;
  @Column({ name: 'password_hash', type: 'varchar', nullable: true }) passwordHash: string | null;
  @Column({ name: 'first_name', type: 'varchar', length: 120 }) firstName: string;
  @Column({ name: 'last_name', type: 'varchar', length: 120 }) lastName: string;
  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true }) emailVerifiedAt: Date | null;
  @Column({ type: 'varchar', length: 10, default: 'USER' }) role: Role;
  @Column({ type: 'varchar', length: 2, nullable: true }) country: string | null;
  @Column({ name: 'phone_number', type: 'varchar', length: 11, nullable: true }) phoneNumber: string | null;
  @Column({ name: 'expected_salary_day', type: 'smallint', nullable: true }) expectedSalaryDay: number | null;
  @Column({ name: 'employer_name', type: 'varchar', length: 120, nullable: true }) employerName: string | null;
  @Column({ name: 'monthly_salary_kobo', type: 'bigint', nullable: true, transformer: bigintToNumber }) monthlySalaryKobo: number | null;
  @Column({ name: 'email_notifications', type: 'boolean', default: true }) emailNotifications: boolean;
  @Column({ name: 'notification_prefs', type: 'jsonb', default: () => "'{}'" }) notificationPrefs: Partial<Record<NotificationKind, boolean>>;
  @Column({ name: 'kyc_status', type: 'varchar', length: 30, default: 'NOT_STARTED' }) kycStatus: KycStatus;
  @Column({ name: 'failed_logins', type: 'int', default: 0 }) failedLogins: number;
  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true }) lockedUntil: Date | null;
  @Column({ name: 'disabled_at', type: 'timestamptz', nullable: true }) disabledAt: Date | null;
  /** Small JPEG thumbnail from the onboarding selfie. Never selected by default, so the guard's per-request load stays light. */
  @Column({ name: 'avatar_jpeg', type: 'bytea', nullable: true, select: false }) avatarJpeg?: Buffer | null;
  @Column({ name: 'avatar_updated_at', type: 'timestamptz', nullable: true }) avatarUpdatedAt: Date | null;
}

@Entity('sessions')
export class Session extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Index({ unique: true }) @Column({ name: 'token_hash', type: 'varchar', length: 64 }) tokenHash: string;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) ip: string | null;
  @Column({ name: 'user_agent', type: 'varchar', length: 300, nullable: true }) userAgent: string | null;
}

@Entity('email_codes')
export class EmailCode extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 10 }) purpose: 'VERIFY' | 'RESET';
  @Column({ name: 'code_hash', type: 'varchar', length: 64 }) codeHash: string;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'used_at', type: 'timestamptz', nullable: true }) usedAt: Date | null;
  @Column({ type: 'int', default: 0 }) attempts: number;
}

@Entity('kyc_checks')
export class KycCheck extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 20 }) provider: string;
  @Column({ name: 'id_type', type: 'varchar', length: 5 }) idType: IdType;
  /** Only the last 4 digits are kept; the full number is never stored. */
  @Column({ name: 'id_last4', type: 'varchar', length: 4 }) idLast4: string;
  /** Encrypted full id number, needed once for the selfie match. Cleared when the check finishes. */
  @Column({ name: 'id_number_enc', type: 'text', nullable: true }) idNumberEnc: string | null;
  /** Keyed HMAC of type + number (see idFingerprint): one verified identity per account, without storing the ID. */
  @Index('IDX_kyc_checks_id_hash') @Column({ name: 'id_hash', type: 'varchar', length: 64, nullable: true }) idHash: string | null;
  @Column({ name: 'provider_ref', type: 'varchar', length: 120, nullable: true }) providerRef: string | null;
  @Column({ type: 'varchar', length: 30 }) status: KycStatus;
  @Column({ type: 'varchar', length: 300, nullable: true }) reason: string | null;
  @Column({ name: 'liveness_passed_at', type: 'timestamptz', nullable: true }) livenessPassedAt: Date | null;
  @Column({ name: 'decided_by', type: 'uuid', nullable: true }) decidedBy: string | null;
}
