import { Injectable } from '@nestjs/common';
import type { ActivityKind, ActivityStatus } from '@paysplit/contracts';
import { EntityManager } from 'typeorm';
import { AppError } from '../common/errors';
import { LedgerAccount, LedgerAccountKind, LedgerEntry, LedgerTransaction } from '../entities';

export interface Posting {
  account: LedgerAccount;
  amountKobo: number;
}

export interface PostInput {
  reference: string;
  userId: string;
  kind: ActivityKind;
  amountKobo: number;
  status: ActivityStatus;
  counterpartyName: string;
  category: string;
  memo?: string | null;
  walletId?: string | null;
  beneficiaryId?: string | null;
  runId?: string | null;
  transferId?: string | null;
  salaryPaymentId?: string | null;
  postings: Posting[];
}

export const accountCode = {
  salary: (userId: string) => `user:${userId}:salary`,
  wallet: (userId: string, walletId: string) => `user:${userId}:wallet:${walletId}`,
  clearing: 'system:clearing',
  inFlight: 'system:in_flight',
};

/**
 * Double-entry ledger service. Every movement creates one balanced transaction
 * whose signed integer-kobo entries sum to zero.
 */
@Injectable()
export class LedgerService {
  async getOrCreateAccount(
    manager: EntityManager,
    code: string,
    kind: LedgerAccountKind,
    userId: string | null,
    walletId: string | null = null,
  ): Promise<LedgerAccount> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(LedgerAccount)
      .values({ code, kind, userId, walletId, balanceKobo: 0 })
      .orIgnore()
      .execute();

    return this.lock(manager, code);
  }

  /** Acquires a row-level `FOR UPDATE` lock on the ledger account. */
  async lock(manager: EntityManager, code: string): Promise<LedgerAccount> {
    const account = await manager
      .getRepository(LedgerAccount)
      .createQueryBuilder('account')
      .setLock('pessimistic_write')
      .where('account.code = :code', { code })
      .getOne();

    if (!account) {
      throw new Error(`Ledger account ${code} missing`);
    }
    return account;
  }

  salary(manager: EntityManager, userId: string): Promise<LedgerAccount> {
    return this.getOrCreateAccount(manager, accountCode.salary(userId), 'SALARY', userId);
  }

  wallet(manager: EntityManager, userId: string, walletId: string): Promise<LedgerAccount> {
    return this.getOrCreateAccount(manager, accountCode.wallet(userId, walletId), 'WALLET', userId, walletId);
  }

  clearing(manager: EntityManager): Promise<LedgerAccount> {
    return this.getOrCreateAccount(manager, accountCode.clearing, 'CLEARING', null);
  }

  inFlight(manager: EntityManager): Promise<LedgerAccount> {
    return this.getOrCreateAccount(manager, accountCode.inFlight, 'IN_FLIGHT', null);
  }

  private validatePostings(reference: string, postings: Posting[]): void {
    if (postings.length < 2) {
      throw new Error(`Ledger transaction ${reference} needs at least two postings`);
    }
    // Every entry must be an exact integer and so must the running totals: entries that cancel out can still
    // pass through values JavaScript cannot represent exactly, so the sum of magnitudes is bounded too.
    const magnitude = postings.reduce((acc, item) => acc + Math.abs(item.amountKobo), 0);
    if (!Number.isSafeInteger(magnitude)) {
      throw new Error(`Ledger transaction ${reference} exceeds the safe integer range`);
    }
    const netSum = postings.reduce((acc, item) => acc + item.amountKobo, 0);
    if (netSum !== 0) {
      throw new Error(`Unbalanced ledger transaction ${reference}: ${netSum}`);
    }

    const hasInvalidAmount = postings.some((item) => !Number.isSafeInteger(item.amountKobo) || item.amountKobo === 0);
    if (hasInvalidAmount) {
      throw new Error('Ledger postings must be non-zero integer kobo');
    }

    for (const item of postings) {
      if (item.account.userId && item.account.balanceKobo + item.amountKobo < 0) {
        throw new AppError('INSUFFICIENT_FUNDS', 'There is not enough money in this account for that.');
      }
    }
  }

  async post(manager: EntityManager, input: PostInput): Promise<LedgerTransaction> {
    this.validatePostings(input.reference, input.postings);

    const { postings, ...txMetadata } = input;
    const txRepo = manager.getRepository(LedgerTransaction);
    const savedTx = await txRepo.save(
      txRepo.create({
        ...txMetadata,
        memo: txMetadata.memo ?? null,
        walletId: txMetadata.walletId ?? null,
        beneficiaryId: txMetadata.beneficiaryId ?? null,
        runId: txMetadata.runId ?? null,
        transferId: txMetadata.transferId ?? null,
        salaryPaymentId: txMetadata.salaryPaymentId ?? null,
      }),
    );

    const entryRows = postings.map((item) => ({
      transactionId: savedTx.id,
      accountId: item.account.id,
      amountKobo: item.amountKobo,
    }));
    await manager.getRepository(LedgerEntry).insert(entryRows);

    const accountRepo = manager.getRepository(LedgerAccount);
    for (const item of postings) {
      await accountRepo.increment({ id: item.account.id }, 'balanceKobo', item.amountKobo);
      item.account.balanceKobo += item.amountKobo;
    }

    return savedTx;
  }

  async balance(manager: EntityManager, code: string): Promise<number> {
    const account = await manager.getRepository(LedgerAccount).findOne({ where: { code } });
    return account?.balanceKobo ?? 0;
  }
}
