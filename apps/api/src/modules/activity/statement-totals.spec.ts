import { describe, expect, it } from 'vitest';
import { summariseStatement, type KindStatusSum } from './statement-totals';

const row = (kind: string, status: string, sumKobo: number, count = 1): KindStatusSum => ({ kind, status, sumKobo, count });

describe('summariseStatement', () => {
  it('counts only successful money as received, allocated or transferred', () => {
    const t = summariseStatement([
      row('PAY_IN', 'SUCCESS', 500_000, 2),
      row('SPLIT_TO_WALLET', 'SUCCESS', 100_000),
      row('SPLIT_TO_BENEFICIARY', 'SUCCESS', 150_000),
      row('WALLET_TO_SALARY', 'SUCCESS', 20_000),
      row('TRANSFER_REVERSAL', 'SUCCESS', 10_000),
    ]);
    expect(t).toMatchObject({ salaryReceivedKobo: 500_000, allocatedToWalletsKobo: 100_000, transferredToBeneficiariesKobo: 150_000, walletToSalaryKobo: 20_000, reversedKobo: 10_000 });
    expect(t.count).toBe(6);
  });

  it('keeps pending and failed amounts out of the totals and reports them separately', () => {
    const t = summariseStatement([
      row('SPLIT_TO_BENEFICIARY', 'SUCCESS', 50_000),
      row('SPLIT_TO_BENEFICIARY', 'PENDING', 30_000),
      row('SPLIT_TO_BENEFICIARY', 'FAILED', 70_000),
      row('PAY_IN', 'PENDING', 9_000),
    ]);
    expect(t.transferredToBeneficiariesKobo).toBe(50_000);
    expect(t.salaryReceivedKobo).toBe(0);
    expect(t.pendingKobo).toBe(39_000);
    expect(t.failedKobo).toBe(70_000);
  });

  it('returns zeros for an empty period', () => {
    expect(summariseStatement([])).toMatchObject({ salaryReceivedKobo: 0, allocatedToWalletsKobo: 0, count: 0, pendingKobo: 0, failedKobo: 0 });
  });
});
