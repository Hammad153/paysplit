export const WALLET_CATEGORIES = ['SAVINGS', 'EMERGENCY', 'RENT', 'BILLS', 'EDUCATION', 'TRAVEL', 'INVESTMENT', 'OTHER'] as const;
export type WalletCategory = (typeof WALLET_CATEGORIES)[number];

/** Wallet accent colours (Figma setup checklist, D22). */
export const WALLET_COLORS = ['GREEN', 'BLUE', 'PURPLE', 'ORANGE', 'RED', 'YELLOW', 'GREY'] as const;
export type WalletColor = (typeof WALLET_COLORS)[number];

export const BENEFICIARY_CATEGORIES = ['FAMILY', 'PERSONAL', 'RENT', 'UTILITIES', 'EDUCATION', 'BILLS', 'OTHER'] as const;
export type BeneficiaryCategory = (typeof BENEFICIARY_CATEGORIES)[number];

export const KYC_STATUSES = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'PENDING_REVIEW',
  'ACTION_REQUIRED',
  'APPROVED',
  'REJECTED',
  'REVERIFICATION_REQUIRED',
] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

export const ID_TYPES = ['BVN', 'NIN'] as const;
export type IdType = (typeof ID_TYPES)[number];

export const DESTINATION_TYPES = ['WALLET', 'BENEFICIARY'] as const;
export type DestinationType = (typeof DESTINATION_TYPES)[number];

export const RULE_METHODS = ['FIXED', 'PERCENT'] as const;
export type RuleMethod = (typeof RULE_METHODS)[number];

export const RULE_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED'] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];

export const RUN_STATUSES = ['PENDING', 'SUCCESSFUL', 'PARTIALLY_COMPLETED', 'FAILED'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_TRIGGERS = ['AUTO', 'MANUAL'] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

export const ITEM_STATUSES = ['SUCCESS', 'PENDING', 'FAILED', 'SKIPPED_INSUFFICIENT_FUNDS'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const TRANSFER_STATUSES = ['PENDING', 'PROCESSING', 'UNCONFIRMED', 'SUCCESS', 'FAILED', 'REVERSED'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const ACTIVITY_KINDS = ['PAY_IN', 'SPLIT_TO_WALLET', 'SPLIT_TO_BENEFICIARY', 'TRANSFER_REVERSAL', 'WALLET_TO_SALARY'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const ACTIVITY_STATUSES = ['PENDING', 'SUCCESS', 'FAILED', 'RETRYING'] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export const COLLECTION_ACCOUNT_STATUSES = ['PENDING', 'ACTIVE', 'FAILED'] as const;
export type CollectionAccountStatus = (typeof COLLECTION_ACCOUNT_STATUSES)[number];

export const ROLES = ['USER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const NOTIFICATION_KINDS = [
  'WELCOME',
  'KYC_RESULT',
  'SALARY_RECEIVED',
  'SPLIT_COMPLETED',
  'DISBURSEMENT_RECEIPT',
  'TRANSFER_FAILED',
  'TRANSFER_RETRYING',
  'INSUFFICIENT_FUNDS',
  'UPCOMING_SPLIT',
  'NEW_LOGIN',
  'MONTHLY_SUMMARY',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Security, verification and failed-payment notices are always sent. Everything else can be switched off per category. */
export const MANDATORY_NOTIFICATION_KINDS = [
  'WELCOME',
  'KYC_RESULT',
  'NEW_LOGIN',
  'TRANSFER_FAILED',
] as const satisfies readonly NotificationKind[];
export const OPTIONAL_NOTIFICATION_KINDS = NOTIFICATION_KINDS.filter(
  (kind) => !(MANDATORY_NOTIFICATION_KINDS as readonly string[]).includes(kind),
) as Exclude<NotificationKind, (typeof MANDATORY_NOTIFICATION_KINDS)[number]>[];

export const COUNTRIES = [{ code: 'NG', name: 'Nigeria', dial: '+234', currency: 'NGN', live: true }] as const;

/** What a support request is about; the PRD's support-contact-rate metric is reported per topic. */
export const SUPPORT_CATEGORIES = ['ONBOARDING', 'SALARY_PAYMENTS', 'RULES', 'TRANSFERS', 'OTHER'] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];
