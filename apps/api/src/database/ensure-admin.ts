import { hash } from '@node-rs/argon2';
import type { DataSource } from 'typeorm';
import { User } from '../entities';

export type AdminAction = 'create' | 'update' | 'refuse';

const ARGON2_ADMIN_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Determines the startup action for `ADMIN_EMAIL`.
 * Existing customer accounts are never silently promoted unless `allowPromote` is set.
 */
export function adminAction(existingUser: Pick<User, 'role'> | null, allowPromote: boolean): AdminAction {
  if (!existingUser) {
    return 'create';
  }
  if (existingUser.role === 'ADMIN' || allowPromote) {
    return 'update';
  }
  return 'refuse';
}

/** Creates or refreshes the configured admin user on startup or migration. */
export async function ensureAdmin(
  dataSource: DataSource,
  rawEmail: string,
  plainPassword: string,
  allowPromote = false,
): Promise<AdminAction> {
  const userRepo = dataSource.getRepository(User);
  const normalizedEmail = rawEmail.trim().toLowerCase();
  const existingUser = await userRepo.findOneBy({ email: normalizedEmail });
  const decision = adminAction(existingUser, allowPromote);

  if (decision === 'refuse') {
    return decision;
  }

  const passwordHash = await hash(plainPassword, ARGON2_ADMIN_OPTIONS);
  if (existingUser) {
    await userRepo.update(
      { id: existingUser.id },
      {
        passwordHash,
        role: 'ADMIN',
        emailVerifiedAt: existingUser.emailVerifiedAt ?? new Date(),
        failedLogins: 0,
        lockedUntil: null,
        disabledAt: null,
      },
    );
  } else {
    await userRepo.insert({
      email: normalizedEmail,
      passwordHash,
      role: 'ADMIN',
      firstName: 'PaySplit',
      lastName: 'Admin',
      emailVerifiedAt: new Date(),
      kycStatus: 'NOT_STARTED',
    });
  }

  return decision;
}

export function maskEmail(email: string): string {
  return email.replace(/(^.).*(@.*$)/, '$1***$2');
}
