import { EmailCode, KycCheck, Session, User } from './identity.entities';
import {
  Beneficiary,
  CollectionAccount,
  LedgerAccount,
  LedgerEntry,
  LedgerTransaction,
  ProviderEvent,
  SalaryPayment,
  SplitRule,
  SplitRun,
  SplitRunItem,
  Transfer,
  Wallet,
  WalletWithdrawal,
} from './money.entities';
import { AuditLog, IdempotencyKey, Notification, SupportRequest } from './ops.entities';

export * from './identity.entities';
export * from './money.entities';
export * from './ops.entities';

export const ENTITIES = [
  User, Session, EmailCode, KycCheck, CollectionAccount, Wallet, Beneficiary, SplitRule,
  LedgerAccount, LedgerTransaction, LedgerEntry, SalaryPayment, SplitRun, SplitRunItem, Transfer,
  ProviderEvent, WalletWithdrawal, Notification, AuditLog, IdempotencyKey, SupportRequest,
];
