import { describe, expect, it } from 'vitest';
import type { EntityManager } from 'typeorm';
import type { LedgerAccount } from '../entities';
import { LedgerService, type PostInput } from './ledger.service';

/** Validation runs before any database access, so a manager that fails on use proves nothing was written. */
const noDb = new Proxy({}, { get: () => () => { throw new Error('database must not be touched'); } }) as unknown as EntityManager;
const account = (balanceKobo = 1_000, userId: string | null = 'u1') => ({ id: Math.random().toString(), balanceKobo, userId }) as unknown as LedgerAccount;
const input = (postings: PostInput['postings']): PostInput => ({
  reference: 'T-1', userId: 'u1', kind: 'PAY_IN', amountKobo: 1, status: 'SUCCESS', counterpartyName: 'x', category: 'SALARY', postings,
});
const post = (postings: PostInput['postings']) => new LedgerService().post(noDb, input(postings));

describe('ledger posting validation', () => {
  it('rejects postings that do not sum to zero', async () => {
    await expect(post([{ account: account(), amountKobo: 100 }, { account: account(), amountKobo: -99 }])).rejects.toThrow(/Unbalanced/);
  });

  it('rejects zero and fractional amounts', async () => {
    await expect(post([{ account: account(), amountKobo: 0 }, { account: account(), amountKobo: 0 }])).rejects.toThrow(/non-zero integer/);
    await expect(post([{ account: account(), amountKobo: 0.5 }, { account: account(), amountKobo: -0.5 }])).rejects.toThrow(/non-zero integer/);
  });

  it('rejects a posting that would overdraw a user account', async () => {
    await expect(post([{ account: account(50), amountKobo: -100 }, { account: account(0, null), amountKobo: 100 }])).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
  });

  it('rejects postings whose running total leaves the safe-integer range even if they cancel out', async () => {
    const big = Number.MAX_SAFE_INTEGER;
    await expect(
      post([
        { account: account(0, null), amountKobo: big },
        { account: account(0, null), amountKobo: big },
        { account: account(0, null), amountKobo: -big },
        { account: account(0, null), amountKobo: -big },
      ]),
    ).rejects.toThrow(/safe/i);
  });

  it('rejects a single-sided posting', async () => {
    await expect(post([{ account: account(0, null), amountKobo: 100 }])).rejects.toThrow();
  });
});
