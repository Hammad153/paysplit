import type {
  WalletColor,
  ActivityKind,
  ActivityStatus,
  BeneficiaryCategory,
  CollectionAccountStatus,
  DestinationType,
  ItemStatus,
  RuleMethod,
  RuleStatus,
  RunStatus,
  RunTrigger,
  TransferStatus,
  WalletCategory,
} from '@paysplit/contracts';
import { Column, Entity, Index } from 'typeorm';
import { bigintToNumber } from '../common/money.transformer';
import { BaseEntity } from './base';

const kobo = (name: string, nullable = false) =>
  Column({ name, type: 'bigint', nullable, transformer: bigintToNumber }) as PropertyDecorator;

@Entity('collection_accounts')
export class CollectionAccount extends BaseEntity {
  @Index({ unique: true }) @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 20 }) provider: string;
  @Column({ name: 'account_number', type: 'varchar', length: 20, nullable: true }) accountNumber: string | null;
  @Column({ name: 'bank_name', type: 'varchar', length: 120, nullable: true }) bankName: string | null;
  @Column({ name: 'account_name', type: 'varchar', length: 200, nullable: true }) accountName: string | null;
  @Index() @Column({ name: 'provider_customer_code', type: 'varchar', length: 80, nullable: true }) providerCustomerCode: string | null;
  @Column({ type: 'varchar', length: 10 }) status: CollectionAccountStatus;
  @Column({ name: 'failure_reason', type: 'varchar', length: 300, nullable: true }) failureReason: string | null;
}

@Entity('wallets')
export class Wallet extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ type: 'varchar', length: 20 }) category: WalletCategory;
  @kobo('target_kobo', true) targetKobo: number | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) description: string | null;
  @Column({ type: 'varchar', length: 10, nullable: true }) color: WalletColor | null;
  @Column({ name: 'archived_at', type: 'timestamptz', nullable: true }) archivedAt: Date | null;
}

@Entity('beneficiaries')
export class Beneficiary extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ type: 'varchar', length: 20 }) category: BeneficiaryCategory;
  @Column({ name: 'bank_code', type: 'varchar', length: 10 }) bankCode: string;
  @Column({ name: 'bank_name', type: 'varchar', length: 120 }) bankName: string;
  @Column({ name: 'account_number', type: 'varchar', length: 10 }) accountNumber: string;
  @Column({ name: 'account_name', type: 'varchar', length: 200 }) accountName: string;
  @Column({ type: 'varchar', length: 100, nullable: true }) narration: string | null;
  @Column({ name: 'recipient_code', type: 'varchar', length: 80, nullable: true }) recipientCode: string | null;
  @Column({ name: 'archived_at', type: 'timestamptz', nullable: true }) archivedAt: Date | null;
}

@Entity('split_rules')
export class SplitRule extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ name: 'destination_type', type: 'varchar', length: 12 }) destinationType: DestinationType;
  @Column({ name: 'destination_id', type: 'uuid' }) destinationId: string;
  @Column({ type: 'varchar', length: 10 }) method: RuleMethod;
  /** kobo for FIXED, basis points for PERCENT */
  @kobo('value') value: number;
  @Column({ type: 'smallint' }) priority: number;
  @Column({ type: 'varchar', length: 10 }) status: RuleStatus;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
}

export type LedgerAccountKind = 'SALARY' | 'WALLET' | 'CLEARING' | 'IN_FLIGHT';

@Entity('ledger_accounts')
export class LedgerAccount extends BaseEntity {
  @Index({ unique: true }) @Column({ type: 'varchar', length: 120 }) code: string;
  @Index() @Column({ name: 'user_id', type: 'uuid', nullable: true }) userId: string | null;
  @Column({ type: 'varchar', length: 12 }) kind: LedgerAccountKind;
  @Column({ name: 'wallet_id', type: 'uuid', nullable: true }) walletId: string | null;
  /** Cache of sum(entries); only the ledger service writes it, inside the same transaction as the entries. */
  @kobo('balance_kobo') balanceKobo: number;
}

/** Business view of a money movement (activity list, receipts). Entries carry the double-entry truth. */
@Entity('ledger_transactions')
export class LedgerTransaction extends BaseEntity {
  @Index({ unique: true }) @Column({ type: 'varchar', length: 120 }) reference: string;
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 30 }) kind: ActivityKind;
  @kobo('amount_kobo') amountKobo: number;
  @Column({ type: 'varchar', length: 10 }) status: ActivityStatus;
  @Column({ name: 'counterparty_name', type: 'varchar', length: 200 }) counterpartyName: string;
  @Column({ type: 'varchar', length: 30 }) category: string;
  @Column({ type: 'varchar', length: 300, nullable: true }) memo: string | null;
  @Column({ name: 'wallet_id', type: 'uuid', nullable: true }) walletId: string | null;
  @Column({ name: 'beneficiary_id', type: 'uuid', nullable: true }) beneficiaryId: string | null;
  @Column({ name: 'run_id', type: 'uuid', nullable: true }) runId: string | null;
  @Column({ name: 'transfer_id', type: 'uuid', nullable: true }) transferId: string | null;
  @Column({ name: 'salary_payment_id', type: 'uuid', nullable: true }) salaryPaymentId: string | null;
}

@Entity('ledger_entries')
export class LedgerEntry {
  @Column({ primary: true, type: 'uuid', generated: 'uuid' }) id: string;
  @Index() @Column({ name: 'transaction_id', type: 'uuid' }) transactionId: string;
  @Index() @Column({ name: 'account_id', type: 'uuid' }) accountId: string;
  /** Signed: positive increases the account, negative decreases it. Entries of one transaction sum to zero. */
  @kobo('amount_kobo') amountKobo: number;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' }) createdAt: Date;
}

@Entity('salary_payments')
export class SalaryPayment extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 20 }) source: 'PROVIDER' | 'ADMIN_TEST';
  @Index({ unique: true }) @Column({ name: 'provider_event_id', type: 'uuid' }) providerEventId: string;
  @kobo('amount_kobo') amountKobo: number;
  @Column({ name: 'sender_name', type: 'varchar', length: 200, nullable: true }) senderName: string | null;
  @Column({ name: 'received_at', type: 'timestamptz' }) receivedAt: Date;
  @Column({ name: 'auto_split_note', type: 'varchar', length: 300, nullable: true }) autoSplitNote: string | null;
  @Column({ name: 'auto_attempted_at', type: 'timestamptz', nullable: true }) autoAttemptedAt: Date | null;
}

@Entity('split_runs')
@Index('UQ_split_runs_idem', ['userId', 'idempotencyKey'], { unique: true, where: '"idempotency_key" IS NOT NULL' })
export class SplitRun extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Index({ unique: true }) @Column({ name: 'salary_payment_id', type: 'uuid' }) salaryPaymentId: string;
  @Column({ type: 'varchar', length: 10 }) trigger: RunTrigger;
  @kobo('base_kobo') baseKobo: number;
  @kobo('available_kobo') availableKobo: number;
  @kobo('allocated_kobo') allocatedKobo: number;
  @Column({ type: 'varchar', length: 25 }) status: RunStatus;
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true }) completedAt: Date | null;
  /** The Idempotency-Key of the manual request that created this run, if any. */
  @Column({ name: 'idempotency_key', type: 'varchar', length: 100, nullable: true }) idempotencyKey: string | null;
}

@Entity('split_run_items')
export class SplitRunItem extends BaseEntity {
  @Index() @Column({ name: 'run_id', type: 'uuid' }) runId: string;
  @Column({ name: 'rule_id', type: 'uuid' }) ruleId: string;
  @Column({ name: 'rule_snapshot', type: 'jsonb' }) ruleSnapshot: Record<string, unknown>;
  @Column({ name: 'destination_type', type: 'varchar', length: 12 }) destinationType: DestinationType;
  @Column({ name: 'destination_id', type: 'uuid' }) destinationId: string;
  @Column({ name: 'destination_name', type: 'varchar', length: 200 }) destinationName: string;
  @kobo('amount_kobo') amountKobo: number;
  @Column({ type: 'varchar', length: 30 }) status: ItemStatus;
  @Column({ type: 'varchar', length: 300, nullable: true }) reason: string | null;
  @Column({ name: 'transfer_id', type: 'uuid', nullable: true }) transferId: string | null;
  @Column({ type: 'smallint' }) position: number;
}

@Entity('transfers')
export class Transfer extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ name: 'beneficiary_id', type: 'uuid' }) beneficiaryId: string;
  @Column({ name: 'run_item_id', type: 'uuid', nullable: true }) runItemId: string | null;
  @Column({ name: 'ledger_transaction_id', type: 'uuid' }) ledgerTransactionId: string;
  @kobo('amount_kobo') amountKobo: number;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 80 }) reference: string;
  @Column({ name: 'provider_ref', type: 'varchar', length: 80, nullable: true }) providerRef: string | null;
  @Column({ type: 'varchar', length: 12 }) status: TransferStatus;
  @Column({ type: 'int', default: 0 }) attempts: number;
  @Column({ name: 'failure_reason', type: 'varchar', length: 300, nullable: true }) failureReason: string | null;
  @Column({ name: 'next_check_at', type: 'timestamptz', nullable: true }) nextCheckAt: Date | null;
}

@Entity('provider_events')
@Index(['provider', 'eventKey'], { unique: true })
export class ProviderEvent extends BaseEntity {
  @Column({ type: 'varchar', length: 20 }) provider: string;
  @Column({ name: 'event_key', type: 'varchar', length: 160 }) eventKey: string;
  @Column({ type: 'varchar', length: 60 }) type: string;
  @Column({ type: 'jsonb' }) payload: Record<string, unknown>;
  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true }) processedAt: Date | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) error: string | null;
}

@Entity('wallet_withdrawals')
@Index('UQ_wallet_withdrawals_idem', ['userId', 'idempotencyKey'], { unique: true, where: '"idempotency_key" IS NOT NULL' })
export class WalletWithdrawal extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ name: 'wallet_id', type: 'uuid' }) walletId: string;
  @kobo('amount_kobo') amountKobo: number;
  @Column({ name: 'ledger_transaction_id', type: 'uuid' }) ledgerTransactionId: string;
  @Column({ name: 'idempotency_key', type: 'varchar', length: 100, nullable: true }) idempotencyKey: string | null;
}
