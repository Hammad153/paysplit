import { forbidden } from '../../common/errors';
import type { User } from '../../entities';

/** Enforces KYC approval before allowing money movement or rule activation. */
export function assertKycApproved(account: User): void {
  if (account.kycStatus !== 'APPROVED') {
    throw forbidden('KYC_REQUIRED', 'Complete your identity verification before you can do this.');
  }
}
