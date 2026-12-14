export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info';

export const statusTone: Record<string, Tone> = {
  SUCCESS: 'ok',
  SUCCESSFUL: 'ok',
  APPROVED: 'ok',
  ACTIVE: 'ok',
  PENDING: 'muted',
  PROCESSING: 'muted',
  IN_PROGRESS: 'muted',
  PENDING_REVIEW: 'muted',
  DRAFT: 'muted',
  NOT_STARTED: 'muted',
  PAUSED: 'warn',
  RETRYING: 'warn',
  UNCONFIRMED: 'warn',
  PARTIALLY_COMPLETED: 'warn',
  ACTION_REQUIRED: 'bad',
  REVERIFICATION_REQUIRED: 'bad',
  SKIPPED_INSUFFICIENT_FUNDS: 'warn',
  FAILED: 'bad',
  REJECTED: 'bad',
  REVERSED: 'bad',
};

export const statusLabel: Record<string, string> = {
  SUCCESS: 'Success',
  SUCCESSFUL: 'Successful',
  PARTIALLY_COMPLETED: 'Partly done',
  SKIPPED_INSUFFICIENT_FUNDS: 'Skipped — insufficient funds',
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  PENDING_REVIEW: 'Pending review',
  ACTION_REQUIRED: 'Action required',
  REVERIFICATION_REQUIRED: 'Re-verification required',
};

export function human(rawStatus: string): string {
  return statusLabel[rawStatus] ?? `${rawStatus.charAt(0)}${rawStatus.slice(1).toLowerCase().replace(/_/g, ' ')}`;
}

export const kindLabel: Record<string, string> = {
  PAY_IN: 'Salary received',
  SPLIT_TO_WALLET: 'Split to wallet',
  SPLIT_TO_BENEFICIARY: 'Transfer to beneficiary',
  TRANSFER_REVERSAL: 'Transfer returned',
  WALLET_TO_SALARY: 'Wallet to salary account',
};
