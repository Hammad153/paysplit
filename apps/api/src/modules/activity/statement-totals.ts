export interface KindStatusSum {
  kind: string;
  status: string;
  sumKobo: number;
  count: number;
}

export interface StatementTotals {
  /** Confirmed salary pay-ins only. */
  salaryReceivedKobo: number;
  allocatedToWalletsKobo: number;
  transferredToBeneficiariesKobo: number;
  walletToSalaryKobo: number;
  reversedKobo: number;
  /** Not yet final: excluded from every figure above. */
  pendingKobo: number;
  failedKobo: number;
  count: number;
}

const PENDING = new Set(['PENDING', 'RETRYING']);

/** Folds per-(kind, status) sums into labelled totals. Only SUCCESS rows move the headline figures. */
export function summariseStatement(rows: readonly KindStatusSum[]): StatementTotals {
  const totals: StatementTotals = {
    salaryReceivedKobo: 0,
    allocatedToWalletsKobo: 0,
    transferredToBeneficiariesKobo: 0,
    walletToSalaryKobo: 0,
    reversedKobo: 0,
    pendingKobo: 0,
    failedKobo: 0,
    count: 0,
  };
  for (const r of rows) {
    totals.count += r.count;
    if (r.status === 'FAILED') totals.failedKobo += r.sumKobo;
    else if (PENDING.has(r.status)) totals.pendingKobo += r.sumKobo;
    else if (r.status === 'SUCCESS') {
      if (r.kind === 'PAY_IN') totals.salaryReceivedKobo += r.sumKobo;
      else if (r.kind === 'SPLIT_TO_WALLET') totals.allocatedToWalletsKobo += r.sumKobo;
      else if (r.kind === 'SPLIT_TO_BENEFICIARY') totals.transferredToBeneficiariesKobo += r.sumKobo;
      else if (r.kind === 'WALLET_TO_SALARY') totals.walletToSalaryKobo += r.sumKobo;
      else if (r.kind === 'TRANSFER_REVERSAL') totals.reversedKobo += r.sumKobo;
    }
  }
  return totals;
}
