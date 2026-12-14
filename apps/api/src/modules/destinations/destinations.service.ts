import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { BeneficiaryInput, WalletInput } from '@paysplit/contracts';
import { In, IsNull } from 'typeorm';
import { AppError, conflict, notFound } from '../../common/errors';
import { AuditService } from '../../core/audit.service';
import { onceForKey } from '../../core/idempotency';
import { accountCode, LedgerService } from '../../core/ledger.service';
import { ProvidersService } from '../../core/providers.service';
import { TxService } from '../../core/tx.service';
import {
  Beneficiary,
  LedgerAccount,
  LedgerTransaction,
  SplitRule,
  Transfer,
  User,
  Wallet,
  WalletWithdrawal,
} from '../../entities';
import { ProviderError } from '../../providers/ports';
import { assertKycApproved } from '../onboarding/kyc-gate';

@Injectable()
export class DestinationsService {
  constructor(
    private readonly txService: TxService,
    private readonly ledgerService: LedgerService,
    private readonly providersService: ProvidersService,
    private readonly auditService: AuditService,
  ) {}

  async listWallets(userId: string) {
    const wallets = await this.txService.manager.getRepository(Wallet).find({
      where: { userId, archivedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });
    const balanceMap = await this.fetchWalletBalances(
      userId,
      wallets.map((wallet) => wallet.id),
    );
    return wallets.map((wallet) => ({ ...wallet, balanceKobo: balanceMap.get(wallet.id) ?? 0 }));
  }

  private async fetchWalletBalances(userId: string, walletIds: string[]): Promise<Map<string, number>> {
    if (walletIds.length === 0) {
      return new Map();
    }
    const ledgerAccounts = await this.txService.manager
      .getRepository(LedgerAccount)
      .find({ where: { userId, walletId: In(walletIds) } });
    return new Map(ledgerAccounts.map((account) => [account.walletId!, account.balanceKobo]));
  }

  async getWallet(userId: string, walletId: string) {
    const wallet = await this.txService.manager
      .getRepository(Wallet)
      .findOne({ where: { id: walletId, userId, archivedAt: IsNull() } });
    if (!wallet) {
      throw notFound('Wallet');
    }

    const [balanceMap, linkedRules, aggregatedTotals] = await Promise.all([
      this.fetchWalletBalances(userId, [walletId]),
      this.txService.manager
        .getRepository(SplitRule)
        .find({ where: { userId, destinationId: walletId, deletedAt: IsNull() } }),
      this.txService.manager
        .getRepository(LedgerTransaction)
        .createQueryBuilder('ltx')
        .select("COALESCE(SUM(CASE WHEN ltx.kind = 'SPLIT_TO_WALLET' THEN ltx.amount_kobo END), 0)", 'allocated')
        .addSelect("COALESCE(SUM(CASE WHEN ltx.kind = 'WALLET_TO_SALARY' THEN ltx.amount_kobo END), 0)", 'moved')
        .where("ltx.user_id = :userId AND ltx.wallet_id = :walletId AND ltx.status = 'SUCCESS'", {
          userId,
          walletId,
        })
        .getRawOne<{ allocated: string; moved: string }>(),
    ]);

    return {
      ...wallet,
      balanceKobo: balanceMap.get(walletId) ?? 0,
      rules: linkedRules,
      totalAllocatedKobo: Number(aggregatedTotals?.allocated ?? 0),
      totalMovedBackKobo: Number(aggregatedTotals?.moved ?? 0),
    };
  }

  async createWallet(userId: string, input: WalletInput) {
    const nameInUse = await this.txService.manager
      .getRepository(Wallet)
      .createQueryBuilder('wallet')
      .where('wallet.user_id = :userId AND lower(wallet.name) = lower(:name) AND wallet.archived_at IS NULL', {
        userId,
        name: input.name,
      })
      .getExists();

    if (nameInUse) {
      throw new AppError('DUPLICATE_NAME', 'You already have a wallet with this name.', 409, {
        name: 'Name already used',
      });
    }

    return this.txService.run(async (manager) => {
      const walletRepo = manager.getRepository(Wallet);
      const created = await walletRepo.save(
        walletRepo.create({
          userId,
          name: input.name,
          category: input.category,
          targetKobo: input.targetKobo ?? null,
          description: input.description ?? null,
          color: input.color ?? null,
        }),
      );
      await this.ledgerService.wallet(manager, userId, created.id);
      await this.auditService.log(
        { actorId: userId, userId, action: 'wallet.created', entity: 'wallet', entityId: created.id },
        manager,
      );
      return { ...created, balanceKobo: 0 };
    });
  }

  async updateWallet(userId: string, walletId: string, input: WalletInput) {
    await this.getWallet(userId, walletId);
    await this.txService.manager.getRepository(Wallet).update(
      { id: walletId, userId },
      {
        name: input.name,
        category: input.category,
        targetKobo: input.targetKobo ?? null,
        description: input.description ?? null,
        color: input.color ?? null,
      },
    );
    return this.getWallet(userId, walletId);
  }

  async deleteWallet(userId: string, walletId: string): Promise<void> {
    await this.txService.run(async (manager) => {
      const wallet = await manager
        .getRepository(Wallet)
        .findOne({ where: { id: walletId, userId, archivedAt: IsNull() } });
      if (!wallet) {
        throw notFound('Wallet');
      }

      const ledgerAccount = await this.ledgerService.wallet(manager, userId, walletId);
      if (ledgerAccount.balanceKobo > 0) {
        throw conflict('WALLET_HAS_BALANCE', 'Move the money out of this wallet before deleting it.');
      }

      const attachedRules = await manager.getRepository(SplitRule).count({
        where: { userId, destinationId: walletId, deletedAt: IsNull(), status: In(['ACTIVE', 'PAUSED', 'DRAFT']) },
      });
      if (attachedRules > 0) {
        throw conflict('WALLET_HAS_RULES', 'Delete the split rules that pay into this wallet first.');
      }

      await manager.getRepository(Wallet).update({ id: walletId }, { archivedAt: new Date() });
      await this.auditService.log(
        { actorId: userId, userId, action: 'wallet.deleted', entity: 'wallet', entityId: walletId },
        manager,
      );
    });
  }

  async withdrawToSalary(user: User, walletId: string, amountKobo: number, idempotencyKey: string) {
    assertKycApproved(user);
    return onceForKey(
      this.txService.manager,
      user.id,
      idempotencyKey,
      `POST /wallets/${walletId}/withdraw ${amountKobo}`,
      () => this.executeWalletWithdrawal(user, walletId, amountKobo, idempotencyKey),
      async () => {
        const done = await this.txService.manager.getRepository(WalletWithdrawal).findOneBy({ userId: user.id, idempotencyKey });
        return done ? { ok: true, transactionId: done.ledgerTransactionId } : null;
      },
    );
  }

  private executeWalletWithdrawal(user: User, walletId: string, amountKobo: number, idempotencyKey: string) {
    return this.txService.run(async (manager) => {
      const wallet = await manager
        .getRepository(Wallet)
        .findOne({ where: { id: walletId, userId: user.id, archivedAt: IsNull() } });
      if (!wallet) {
        throw notFound('Wallet');
      }

      const salaryAccount = await this.ledgerService.salary(manager, user.id);
      const walletAccount = await this.ledgerService.lock(manager, accountCode.wallet(user.id, walletId));
      if (walletAccount.balanceKobo < amountKobo) {
        throw new AppError('INSUFFICIENT_FUNDS', 'This wallet does not have that much.', 422, {
          amountKobo: 'More than the wallet balance',
        });
      }

      const ledgerTx = await this.ledgerService.post(manager, {
        reference: `WDR-${walletId.slice(0, 8)}-${randomUUID()}`,
        userId: user.id,
        kind: 'WALLET_TO_SALARY',
        amountKobo,
        status: 'SUCCESS',
        counterpartyName: wallet.name,
        category: wallet.category,
        walletId,
        postings: [
          { account: walletAccount, amountKobo: -amountKobo },
          { account: salaryAccount, amountKobo },
        ],
      });

      await manager.getRepository(WalletWithdrawal).insert({
        userId: user.id,
        walletId,
        amountKobo,
        ledgerTransactionId: ledgerTx.id,
        idempotencyKey,
      });
      await this.auditService.log(
        {
          actorId: user.id,
          userId: user.id,
          action: 'wallet.withdrawn',
          entity: 'wallet',
          entityId: walletId,
          meta: { amountKobo },
        },
        manager,
      );

      return { ok: true, transactionId: ledgerTx.id };
    });
  }

  banks(user: User) {
    return this.providersService
      .paymentFor(user)
      .listBanks()
      .catch((error) => this.mapProviderError(error));
  }

  private mapProviderError(error: unknown): never {
    if (error instanceof ProviderError) {
      throw new AppError('PROVIDER_ERROR', error.userMessage, error.retryable ? 503 : 422);
    }
    throw error;
  }

  async resolve(user: User, bankCode: string, accountNumber: string) {
    const paymentAdapter = this.providersService.paymentFor(user);
    const [accountInfo, bankList] = await Promise.all([
      paymentAdapter.resolveAccount(bankCode, accountNumber).catch((error) => this.mapProviderError(error)),
      this.banks(user),
    ]);

    const matchedBank = bankList.find((entry) => entry.code === bankCode);
    if (!matchedBank) {
      throw new AppError('UNKNOWN_BANK', 'Pick a bank from the list.', 422, { bankCode: 'Pick a bank from the list' });
    }
    return { accountName: accountInfo.accountName, bankName: matchedBank.name };
  }

  /** Account numbers leave the API masked; the full number is only available through revealAccountNumber. */
  private masked<T extends { accountNumber: string; recipientCode?: string | null }>(beneficiary: T) {
    const { recipientCode: _recipient, ...rest } = beneficiary;
    return { ...rest, accountNumber: `${'•'.repeat(6)}${beneficiary.accountNumber.slice(-4)}`, accountLast4: beneficiary.accountNumber.slice(-4) };
  }

  async listBeneficiaries(userId: string) {
    const rows = await this.txService.manager.getRepository(Beneficiary).find({
      where: { userId, archivedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });
    return rows.map((row) => this.masked(row));
  }

  async revealAccountNumber(userId: string, beneficiaryId: string) {
    const beneficiary = await this.txService.manager.getRepository(Beneficiary).findOneBy({ id: beneficiaryId, userId, archivedAt: IsNull() });
    if (!beneficiary) throw notFound('Beneficiary');
    await this.auditService.log({ actorId: userId, userId, action: 'beneficiary.account_number_revealed', entity: 'beneficiary', entityId: beneficiaryId });
    return { accountNumber: beneficiary.accountNumber };
  }

  async getBeneficiary(userId: string, beneficiaryId: string) {
    const beneficiary = await this.txService.manager
      .getRepository(Beneficiary)
      .findOne({ where: { id: beneficiaryId, userId, archivedAt: IsNull() } });
    if (!beneficiary) {
      throw notFound('Beneficiary');
    }

    const [linkedRules, sentSummary] = await Promise.all([
      this.txService.manager
        .getRepository(SplitRule)
        .find({ where: { userId, destinationId: beneficiaryId, deletedAt: IsNull() } }),
      this.txService.manager
        .getRepository(Transfer)
        .createQueryBuilder('trf')
        .select('COALESCE(SUM(trf.amount_kobo), 0)', 'sent')
        .where("trf.beneficiary_id = :beneficiaryId AND trf.user_id = :userId AND trf.status = 'SUCCESS'", {
          beneficiaryId,
          userId,
        })
        .getRawOne<{ sent: string }>(),
    ]);

    return { ...this.masked(beneficiary), rules: linkedRules, totalSentKobo: Number(sentSummary?.sent ?? 0) };
  }

  async createBeneficiary(user: User, input: BeneficiaryInput) {
    const alreadySaved = await this.txService.manager.getRepository(Beneficiary).exists({
      where: { userId: user.id, bankCode: input.bankCode, accountNumber: input.accountNumber, archivedAt: IsNull() },
    });
    if (alreadySaved) {
      throw new AppError('DUPLICATE_BENEFICIARY', 'This account is already saved as a beneficiary.', 409, {
        accountNumber: 'Already saved',
      });
    }

    const resolvedAccount = await this.resolve(user, input.bankCode, input.accountNumber);
    const recipient = await this.providersService
      .paymentFor(user)
      .createRecipient({
        name: resolvedAccount.accountName,
        accountNumber: input.accountNumber,
        bankCode: input.bankCode,
      })
      .catch((error) => this.mapProviderError(error));

    return this.txService.run(async (manager) => {
      const beneficiaryRepo = manager.getRepository(Beneficiary);
      const created = await beneficiaryRepo.save(
        beneficiaryRepo.create({
          userId: user.id,
          name: input.name,
          category: input.category,
          bankCode: input.bankCode,
          bankName: resolvedAccount.bankName,
          accountNumber: input.accountNumber,
          accountName: resolvedAccount.accountName,
          narration: input.narration ?? null,
          recipientCode: recipient.recipientCode,
        }),
      );
      await this.auditService.log(
        { actorId: user.id, userId: user.id, action: 'beneficiary.created', entity: 'beneficiary', entityId: created.id },
        manager,
      );
      return this.masked(created);
    });
  }

  async updateBeneficiary(
    userId: string,
    beneficiaryId: string,
    input: { name?: string; category?: Beneficiary['category']; narration?: string | null },
  ) {
    await this.getBeneficiary(userId, beneficiaryId);
    await this.txService.manager.getRepository(Beneficiary).update({ id: beneficiaryId, userId }, input);
    return this.getBeneficiary(userId, beneficiaryId);
  }

  async deleteBeneficiary(userId: string, beneficiaryId: string): Promise<void> {
    await this.txService.run(async (manager) => {
      const beneficiary = await manager
        .getRepository(Beneficiary)
        .findOne({ where: { id: beneficiaryId, userId, archivedAt: IsNull() } });
      if (!beneficiary) {
        throw notFound('Beneficiary');
      }

      const activeTransfers = await manager.getRepository(Transfer).count({
        where: { beneficiaryId, status: In(['PENDING', 'PROCESSING', 'UNCONFIRMED']) },
      });
      if (activeTransfers > 0) {
        throw conflict(
          'BENEFICIARY_HAS_PENDING',
          'A transfer to this beneficiary is still in progress. Try again when it finishes.',
        );
      }

      const attachedRules = await manager.getRepository(SplitRule).count({
        where: { userId, destinationId: beneficiaryId, deletedAt: IsNull() },
      });
      if (attachedRules > 0) {
        throw conflict('BENEFICIARY_HAS_RULES', 'Delete the split rules that pay this beneficiary first.');
      }

      await manager.getRepository(Beneficiary).update({ id: beneficiaryId }, { archivedAt: new Date() });
      await this.auditService.log(
        { actorId: userId, userId, action: 'beneficiary.deleted', entity: 'beneficiary', entityId: beneficiaryId },
        manager,
      );
    });
  }
}
