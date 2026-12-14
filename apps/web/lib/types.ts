import type {
  WalletColor,
  ActivityKind,
  ActivityStatus,
  BeneficiaryCategory,
  DestinationType,
  ItemStatus,
  KycStatus,
  RuleMethod,
  RuleStatus,
  RunStatus,
  WalletCategory,
} from '@paysplit/contracts';

export interface Me {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'USER' | 'ADMIN';
  hasPassword: boolean;
  memberSince: string;
  /** Own profile photo from the onboarding selfie; null means show initials. */
  avatarUrl: string | null;
  country: string | null;
  phoneNumber: string | null;
  employerName: string | null;
  monthlySalaryKobo: number | null;
  expectedSalaryDay: number | null;
  nextSalaryDate: string | null;
  emailNotifications: boolean;
  notificationPrefs: Partial<Record<string, boolean>>;
  kycStatus: KycStatus;
  collectionAccount: { status: string; accountNumber: string | null; accountName: string | null; bankName: string | null; failureReason: string | null } | null;
  checklist: { key: string; label: string; done: boolean }[];
}

export interface Wallet {
  id: string;
  name: string;
  category: WalletCategory;
  targetKobo: number | null;
  description: string | null;
  color: WalletColor | null;
  balanceKobo: number;
  createdAt: string;
}

export interface Beneficiary {
  id: string;
  name: string;
  category: BeneficiaryCategory;
  bankCode: string;
  bankName: string;
  /** Masked by the API (•••••• plus the last four digits). */
  accountNumber: string;
  accountLast4: string;
  accountName: string;
  narration: string | null;
  createdAt: string;
}

export interface Rule {
  id: string;
  name: string;
  destinationType: DestinationType;
  destinationId: string;
  destinationName: string;
  method: RuleMethod;
  value: number;
  priority: number;
  status: RuleStatus;
  createdAt: string;
}

export interface Activity {
  id: string;
  reference: string;
  kind: ActivityKind;
  amountKobo: number;
  status: ActivityStatus;
  counterpartyName: string;
  category: string;
  memo: string | null;
  direction: 'in' | 'out';
  createdAt: string;
  runId: string | null;
  walletId: string | null;
  beneficiaryId: string | null;
}

export interface Run {
  id: string;
  trigger: 'AUTO' | 'MANUAL';
  baseKobo: number;
  availableKobo: number;
  allocatedKobo: number;
  status: RunStatus;
  createdAt: string;
  completedAt: string | null;
  userName?: string;
  toWalletsKobo?: number;
  toBeneficiariesKobo?: number;
  remainingKobo?: number;
}

export interface RunItem {
  id: string;
  destinationType: DestinationType;
  destinationName: string;
  amountKobo: number;
  status: ItemStatus;
  reason: string | null;
  ruleSnapshot: { name: string; method: RuleMethod; value: number; priority: number; availableAtTurnKobo?: number };
  transfer: { status?: string; reference?: string; failureReason?: string | null } | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}
