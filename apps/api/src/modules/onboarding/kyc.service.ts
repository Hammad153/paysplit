import { Inject, Injectable } from '@nestjs/common';
import type { KycIdentityInput, KycStatus } from '@paysplit/contracts';
import { In, MoreThan, Not } from 'typeorm';
import { decrypt, encrypt, idFingerprint } from '../../common/crypto';
import { AppError } from '../../common/errors';
import { ENV, Env } from '../../config/env';
import { AuditService } from '../../core/audit.service';
import { JOB, JobsService } from '../../core/jobs.service';
import { NotificationsService } from '../../core/notifications.service';
import { ProvidersService } from '../../core/providers.service';
import { TxService } from '../../core/tx.service';
import { KycCheck, User } from '../../entities';
import { ProviderError } from '../../providers/ports';
import { decodeAvatar } from './avatar';

const MIN_SELFIE_CONFIDENCE = 70;
const DAY_IN_MS = 86_400_000;
export const KYC_ATTEMPTS_PER_DAY = 5;

const KYC_NOTIFICATION_COPY: Record<string, [string, string]> = {
  APPROVED: ['Identity verification complete', 'Your account is now verified. Split rules are unlocked and your salary account is being provisioned.'],
  REJECTED: ['Identity verification declined', 'We were unable to approve your verification details.'],
  PENDING_REVIEW: ['Verification under review', 'Our team is reviewing your submission and will notify you by email shortly.'],
  ACTION_REQUIRED: ['Verification update needed', 'Please review your submitted details and try again.'],
};

function normalizeAlpha(value: string): string {
  return value.normalize('NFKD').replace(/[^a-z]/gi, '').toLowerCase();
}

/** Verifies that both registered user names appear in the identity record in any order. */
export function namesMatch(
  user: { firstName: string; lastName: string },
  record: { firstName: string; lastName: string },
): boolean {
  const tokens = [record.firstName, record.lastName]
    .flatMap((part) => part.split(/\s+/))
    .map(normalizeAlpha)
    .filter(Boolean);
  const recordNameSet = new Set(tokens);
  return recordNameSet.has(normalizeAlpha(user.firstName)) && recordNameSet.has(normalizeAlpha(user.lastName));
}

@Injectable()
export class KycService {
  constructor(
    private readonly txService: TxService,
    private readonly providersService: ProvidersService,
    private readonly notifications: NotificationsService,
    private readonly auditService: AuditService,
    private readonly jobsService: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  latest(userId: string) {
    return this.txService.manager
      .getRepository(KycCheck)
      .findOne({ where: { userId }, order: { createdAt: 'DESC' } });
  }

  async status(user: User) {
    const latestCheck = await this.latest(user.id);
    const verifier = this.providersService.verificationFor(user);

    let step: 'PROFILE' | 'DONE' | 'LIVENESS' | 'IDENTITY' = 'IDENTITY';
    if (!user.phoneNumber) {
      step = 'PROFILE';
    } else if (user.kycStatus === 'APPROVED') {
      step = 'DONE';
    } else if (latestCheck?.status === 'IN_PROGRESS') {
      step = 'LIVENESS';
    }

    return {
      status: user.kycStatus,
      providerConfigured: verifier.configured,
      sandboxMode: this.env.KYC_PROVIDER === 'dojah',
      step,
      check: latestCheck && {
        idType: latestCheck.idType,
        idLast4: latestCheck.idLast4,
        status: latestCheck.status,
        reason: latestCheck.reason,
        updatedAt: latestCheck.updatedAt,
      },
    };
  }

  private mapProviderFailure(error: unknown): never {
    if (error instanceof ProviderError) {
      throw new AppError('KYC_PROVIDER', error.userMessage, error.retryable ? 503 : 422);
    }
    throw error;
  }

  private assertEligibleForSubmission(user: User): void {
    if (!user.phoneNumber) {
      throw new AppError('PROFILE_INCOMPLETE', 'Add your country and phone number first.', 409);
    }
    if (user.kycStatus === 'APPROVED') {
      throw new AppError('ALREADY_VERIFIED', 'Your identity is already verified.', 409);
    }
    if (user.kycStatus === 'REJECTED') {
      throw new AppError('KYC_REJECTED', 'Your verification was declined. Contact support to review it.', 409);
    }
    if (user.kycStatus === 'PENDING_REVIEW') {
      throw new AppError(
        'KYC_IN_REVIEW',
        'Your verification is being reviewed. We will email you when it is done.',
        409,
      );
    }
  }

  async submitIdentity(user: User, input: KycIdentityInput) {
    this.assertEligibleForSubmission(user);

    const checkRepo = this.txService.manager.getRepository(KycCheck);
    const dailyAttempts = await checkRepo.count({
      where: { userId: user.id, createdAt: MoreThan(new Date(Date.now() - DAY_IN_MS)) },
    });
    if (dailyAttempts >= KYC_ATTEMPTS_PER_DAY) {
      throw new AppError(
        'KYC_TOO_MANY_ATTEMPTS',
        'You have tried to verify too many times today. Please try again tomorrow.',
        429,
      );
    }

    const verifier = this.providersService.verificationFor(user);
    const isSharedSandboxId = verifier.isSharedTestId?.(input.idType, input.idNumber) ?? false;
    const fingerprint = isSharedSandboxId
      ? null
      : idFingerprint(input.idType, input.idNumber, this.env.DATA_ENCRYPTION_KEY);

    if (fingerprint) {
      const duplicateExists = await checkRepo.exist({
        where: {
          idHash: fingerprint,
          userId: Not(user.id),
          status: In(['APPROVED', 'IN_PROGRESS', 'PENDING_REVIEW']),
        },
      });
      if (duplicateExists) {
        throw new AppError(
          'ID_ALREADY_USED',
          'This ID is already linked to another PaySplit account. Contact support if this is your ID.',
          409,
          { idNumber: 'Already linked to another account' },
        );
      }
    }

    const identityRecord = await verifier
      .lookupIdentity(input.idType, input.idNumber)
      .catch((error) => this.mapProviderFailure(error));

    const nameMatched = verifier.name === 'noop' || namesMatch(user, identityRecord);
    const nextStatus: KycStatus = nameMatched ? 'IN_PROGRESS' : 'ACTION_REQUIRED';

    await this.txService.run(async (manager) => {
      await manager.getRepository(KycCheck).insert({
        userId: user.id,
        provider: verifier.name,
        idType: input.idType,
        idLast4: input.idNumber.slice(-4),
        idNumberEnc: nameMatched ? encrypt(input.idNumber, this.env.DATA_ENCRYPTION_KEY) : null,
        idHash: fingerprint,
        providerRef: identityRecord.providerRef,
        status: nextStatus,
        reason: nameMatched ? null : 'The name on this ID does not match your account name.',
      });
      await manager.getRepository(User).update({ id: user.id }, { kycStatus: nextStatus });
      await this.auditService.log(
        {
          actorId: user.id,
          userId: user.id,
          action: 'kyc.identity_submitted',
          meta: { idType: input.idType, matched: nameMatched },
        },
        manager,
      );
    });

    if (!nameMatched) {
      throw new AppError(
        'NAME_MISMATCH',
        'The name on this ID does not match your account name. Check the number. If your name is spelled differently on your ID, contact support from Settings.',
        422,
        { idNumber: 'Name on this ID does not match' },
      );
    }

    return this.status({ ...user, kycStatus: nextStatus } as User);
  }

  async submitLiveness(user: User, selfieImage: string, avatarImage?: string) {
    const activeCheck = await this.latest(user.id);
    if (!activeCheck || activeCheck.status !== 'IN_PROGRESS' || !activeCheck.idNumberEnc) {
      throw new AppError('IDENTITY_FIRST', 'Verify your BVN or NIN before the selfie step.', 409);
    }

    const verifier = this.providersService.verificationFor(user);
    const plainIdNumber = decrypt(activeCheck.idNumberEnc, this.env.DATA_ENCRYPTION_KEY);
    const selfieResult = await verifier
      .verifySelfie(activeCheck.idType, plainIdNumber, selfieImage)
      .catch((error) => this.mapProviderFailure(error));

    let nextStatus: KycStatus;
    let statusReason: string | null = null;

    if (!selfieResult.live) {
      nextStatus = 'IN_PROGRESS';
      statusReason = 'We could not confirm a live selfie. Face the camera in good light and try again.';
    } else if (selfieResult.match && selfieResult.confidence >= MIN_SELFIE_CONFIDENCE) {
      nextStatus = 'APPROVED';
    } else {
      nextStatus = 'PENDING_REVIEW';
      statusReason = 'Your selfie needs a manual check. We will email you the result.';
    }

    await this.decide(user.id, nextStatus, statusReason, null, activeCheck.id);

    if (!selfieResult.live) {
      throw new AppError('LIVENESS_FAILED', statusReason!, 422);
    }

    const validAvatar = decodeAvatar(avatarImage);
    if (validAvatar) {
      await this.txService.manager
        .getRepository(User)
        .update({ id: user.id }, { avatarJpeg: validAvatar, avatarUpdatedAt: new Date() });
    }

    return this.status({ ...user, kycStatus: nextStatus } as User);
  }

  async decide(
    userId: string,
    status: KycStatus,
    reason: string | null,
    decidedBy: string | null,
    checkId?: string,
  ): Promise<void> {
    await this.txService.run(async (manager, afterCommit) => {
      const checkRepo = manager.getRepository(KycCheck);
      const targetCheck = checkId
        ? await checkRepo.findOneByOrFail({ id: checkId })
        : await checkRepo.findOne({ where: { userId }, order: { createdAt: 'DESC' } });

      const isTerminal = status === 'APPROVED' || status === 'REJECTED';
      if (targetCheck) {
        await checkRepo.update(
          { id: targetCheck.id },
          {
            status,
            reason,
            decidedBy,
            livenessPassedAt: status === 'APPROVED' ? new Date() : targetCheck.livenessPassedAt,
            idNumberEnc: isTerminal ? null : targetCheck.idNumberEnc,
          },
        );
      }

      await manager.getRepository(User).update({ id: userId }, { kycStatus: status });
      await this.auditService.log(
        {
          actorId: decidedBy ?? userId,
          userId,
          action: 'kyc.status_changed',
          meta: { status, by: decidedBy ? 'admin' : 'provider' },
        },
        manager,
      );

      if (status !== 'IN_PROGRESS') {
        const [title, defaultBody] = KYC_NOTIFICATION_COPY[status] ?? ['Verification update', ''];
        const body = status === 'APPROVED' ? defaultBody : (reason ?? defaultBody);
        await this.notifications.notify(manager, afterCommit, {
          userId,
          kind: 'KYC_RESULT',
          title,
          body,
          link: '/kyc',
        });
      }

      if (status === 'APPROVED') {
        afterCommit(() =>
          this.jobsService.enqueue(JOB.createCollectionAccount, { userId }, { jobId: `dva:${userId}` }),
        );
      }
    });
  }
}
