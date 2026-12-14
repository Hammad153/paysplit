import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AppError } from '../../common/errors';
import { JOB, JobsService } from '../../core/jobs.service';
import { NotificationsService } from '../../core/notifications.service';
import { ProvidersService } from '../../core/providers.service';
import { TxService } from '../../core/tx.service';
import { CollectionAccount, User } from '../../entities';
import { ProviderError } from '../../providers/ports';
import { assertKycApproved } from './kyc-gate';

const PENDING_COOLDOWN_MS = 2 * 60_000;

@Injectable()
export class AccountService implements OnModuleInit {
  private readonly logger = new Logger('CollectionAccount');

  constructor(
    private readonly txService: TxService,
    private readonly jobsService: JobsService,
    private readonly providersService: ProvidersService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.jobsService.register(JOB.createCollectionAccount, (payload: { userId: string }) =>
      this.provision(payload.userId),
    );
  }

  get(userId: string) {
    return this.txService.manager.getRepository(CollectionAccount).findOne({ where: { userId } });
  }

  async request(user: User) {
    assertKycApproved(user);
    const currentAccount = await this.get(user.id);

    if (currentAccount?.status === 'ACTIVE') {
      return currentAccount;
    }

    const recentlyRequested =
      currentAccount?.status === 'PENDING' && currentAccount.updatedAt > new Date(Date.now() - PENDING_COOLDOWN_MS);
    if (recentlyRequested) {
      throw new AppError('ACCOUNT_PENDING', 'Your account is being set up. This usually takes a minute.', 409);
    }

    await this.jobsService.enqueue(
      JOB.createCollectionAccount,
      { userId: user.id },
      { jobId: `dva:${user.id}:${Date.now()}` },
    );
    return this.get(user.id);
  }

  async provision(userId: string): Promise<void> {
    const accountOwner = await this.txService.manager.getRepository(User).findOneOrFail({ where: { id: userId } });
    if (accountOwner.kycStatus !== 'APPROVED') {
      return;
    }

    const paymentAdapter = this.providersService.paymentFor(accountOwner);
    await this.txService.manager
      .createQueryBuilder()
      .insert()
      .into(CollectionAccount)
      .values({ userId, provider: paymentAdapter.name, status: 'PENDING' })
      .orIgnore()
      .execute();

    const record = await this.get(userId);
    if (!record || record.status === 'ACTIVE') {
      return;
    }

    try {
      const provisioned = await paymentAdapter.createCollectionAccount({
        email: accountOwner.email,
        firstName: accountOwner.firstName,
        lastName: accountOwner.lastName,
        phone: accountOwner.phoneNumber,
      });

      await this.txService.run(async (manager, afterCommit) => {
        await manager.getRepository(CollectionAccount).update(
          { userId },
          {
            provider: paymentAdapter.name,
            providerCustomerCode: provisioned.customerRef,
            accountNumber: provisioned.accountNumber,
            accountName: provisioned.accountName,
            bankName: provisioned.bankName,
            status: provisioned.ready ? 'ACTIVE' : 'PENDING',
            failureReason: null,
          },
        );

        if (provisioned.ready) {
          await this.notifications.notify(manager, afterCommit, {
            userId,
            kind: 'KYC_RESULT',
            title: 'Dedicated salary account ready',
            body: `Use account ${provisioned.accountNumber} (${provisioned.bankName}) for payroll deposits. Incoming funds will split automatically.`,
            link: '/dashboard',
            dedupeKey: `dva-ready:${userId}`,
          });
        }
      });
    } catch (error) {
      const failureReason =
        error instanceof ProviderError ? error.userMessage : 'We could not create your account right now.';
      await this.txService.manager
        .getRepository(CollectionAccount)
        .update({ userId }, { status: 'FAILED', failureReason: failureReason.slice(0, 300) });

      this.logger.warn(`provision ${userId} failed: ${error instanceof Error ? error.message : error}`);
      if (error instanceof ProviderError && error.retryable) {
        throw error;
      }
    }
  }

  async markAssigned(
    customerRef: string,
    accountDetails: { accountNumber: string; accountName: string; bankName: string },
  ): Promise<boolean> {
    const result = await this.txService.manager
      .getRepository(CollectionAccount)
      .update({ providerCustomerCode: customerRef }, { ...accountDetails, status: 'ACTIVE', failureReason: null });
    return (result.affected ?? 0) > 0;
  }

  async markFailed(customerRef: string, reason: string): Promise<boolean> {
    const result = await this.txService.manager
      .getRepository(CollectionAccount)
      .update({ providerCustomerCode: customerRef }, { status: 'FAILED', failureReason: reason });
    return (result.affected ?? 0) > 0;
  }
}
