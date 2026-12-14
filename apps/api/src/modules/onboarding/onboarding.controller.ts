import { verify } from '@node-rs/argon2';
import { Body, Controller, Get, HttpCode, NotFoundException, Patch, Post, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { kycIdentitySchema, kycLivenessSchema, nextSalaryDate, profileSchema } from '@paysplit/contracts';
import type { Response } from 'express';
import { IsNull } from 'typeorm';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { AuditService } from '../../core/audit.service';
import { TxService } from '../../core/tx.service';
import { AppError } from '../../common/errors';
import { Beneficiary, SplitRule, User, Wallet } from '../../entities';
import { CurrentUser } from '../auth/decorators';
import { AccountService } from './account.service';
import { KycService } from './kyc.service';

@ApiTags('profile')
@Controller()
export class OnboardingController {
  constructor(
    private readonly txService: TxService,
    private readonly kycService: KycService,
    private readonly accountService: AccountService,
    private readonly audit: AuditService,
  ) {}

  @Get('me')
  async me(@CurrentUser() currentUser: User) {
    const [collectionAccount, walletCount, beneficiaryCount, activeRuleCount] = await Promise.all([
      this.accountService.get(currentUser.id),
      this.txService.manager.getRepository(Wallet).count({ where: { userId: currentUser.id, archivedAt: IsNull() } }),
      this.txService.manager
        .getRepository(Beneficiary)
        .count({ where: { userId: currentUser.id, archivedAt: IsNull() } }),
      this.txService.manager
        .getRepository(SplitRule)
        .count({ where: { userId: currentUser.id, status: 'ACTIVE', deletedAt: IsNull() } }),
    ]);

    const checklist = [
      { key: 'signup', label: 'Sign up', done: true },
      { key: 'profile', label: 'Add country and phone', done: Boolean(currentUser.phoneNumber) },
      { key: 'kyc', label: 'Verify your identity', done: currentUser.kycStatus === 'APPROVED' },
      { key: 'salaryDay', label: 'Set your expected salary day', done: Boolean(currentUser.expectedSalaryDay) },
      { key: 'destination', label: 'Add a wallet or beneficiary', done: walletCount + beneficiaryCount > 0 },
      { key: 'rule', label: 'Activate your first split rule', done: activeRuleCount > 0 },
    ];

    return {
      id: currentUser.id,
      email: currentUser.email,
      firstName: currentUser.firstName,
      lastName: currentUser.lastName,
      role: currentUser.role,
      hasPassword: Boolean(currentUser.passwordHash),
      memberSince: currentUser.createdAt,
      avatarUrl: currentUser.avatarUpdatedAt ? `/api/me/avatar?v=${currentUser.avatarUpdatedAt.getTime()}` : null,
      country: currentUser.country,
      phoneNumber: currentUser.phoneNumber,
      expectedSalaryDay: currentUser.expectedSalaryDay,
      employerName: currentUser.employerName,
      monthlySalaryKobo: currentUser.monthlySalaryKobo,
      nextSalaryDate: currentUser.expectedSalaryDay
        ? nextSalaryDate(currentUser.expectedSalaryDay).toISOString()
        : null,
      emailNotifications: currentUser.emailNotifications,
      notificationPrefs: currentUser.notificationPrefs ?? {},
      kycStatus: currentUser.kycStatus,
      collectionAccount: collectionAccount && {
        status: collectionAccount.status,
        accountNumber: collectionAccount.accountNumber,
        accountName: collectionAccount.accountName,
        bankName: collectionAccount.bankName,
        failureReason: collectionAccount.failureReason,
      },
      checklist,
    };
  }

  @Patch('me/profile')
  async profile(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(profileSchema)) payload: z.infer<typeof profileSchema>,
  ) {
    const { currentPassword, notificationPrefs, ...fields } = payload;
    // Replacing a phone number that is already on file is a sensitive change: the password must be re-entered.
    const changesPhone = fields.phoneNumber !== undefined && currentUser.phoneNumber && fields.phoneNumber !== currentUser.phoneNumber;
    if (changesPhone) {
      const confirmed = Boolean(currentPassword && currentUser.passwordHash) && (await verify(currentUser.passwordHash!, currentPassword!).catch(() => false));
      if (!confirmed) {
        throw new AppError('REAUTH_REQUIRED', 'Enter your current password to change your phone number.', 403, { currentPassword: 'Current password is required' });
      }
    }
    const update = { ...fields, ...(notificationPrefs ? { notificationPrefs: { ...currentUser.notificationPrefs, ...notificationPrefs } } : {}) };
    await this.txService.manager.getRepository(User).update({ id: currentUser.id }, update);
    if (changesPhone) await this.audit.log({ actorId: currentUser.id, userId: currentUser.id, action: 'profile.phone_changed', entity: 'user', entityId: currentUser.id });
    return this.me({ ...currentUser, ...update } as User);
  }

  @Get('me/avatar')
  async avatar(@CurrentUser() currentUser: User, @Res() response: Response) {
    const userRow = await this.txService.manager
      .getRepository(User)
      .createQueryBuilder('usr')
      .addSelect('usr.avatarJpeg')
      .where('usr.id = :id', { id: currentUser.id })
      .getOne();

    if (!userRow?.avatarJpeg) {
      throw new NotFoundException('No profile photo yet');
    }

    response
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(userRow.avatarJpeg);
  }

  @Get('kyc')
  status(@CurrentUser() currentUser: User) {
    return this.kycService.status(currentUser);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('kyc/identity')
  identity(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(kycIdentitySchema)) payload: z.infer<typeof kycIdentitySchema>,
  ) {
    return this.kycService.submitIdentity(currentUser, payload);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('kyc/liveness')
  liveness(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(kycLivenessSchema)) payload: z.infer<typeof kycLivenessSchema>,
  ) {
    return this.kycService.submitLiveness(currentUser, payload.selfieImage, payload.avatarImage);
  }

  @Get('account')
  account(@CurrentUser() currentUser: User) {
    return this.accountService.get(currentUser.id);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(200)
  @Post('account')
  requestAccount(@CurrentUser() currentUser: User) {
    return this.accountService.request(currentUser);
  }
}
