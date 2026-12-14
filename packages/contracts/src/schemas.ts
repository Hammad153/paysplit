import { z } from 'zod';
import {
  BENEFICIARY_CATEGORIES,
  DESTINATION_TYPES,
  ID_TYPES,
  OPTIONAL_NOTIFICATION_KINDS,
  RULE_METHODS,
  SUPPORT_CATEGORIES,
  WALLET_CATEGORIES,
  WALLET_COLORS,
} from './enums';

function isValidIsoCalendarDay(candidate: string): boolean {
  const parsed = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate;
}

/** Validates a real YYYY-MM-DD calendar date (e.g., rejects 2026-02-31). */
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine(isValidIsoCalendarDay, 'Enter a real date');

/** Normalizes Nigerian mobile numbers to 11 digits (e.g., +2348012345678 -> 08012345678). */
export function normalisePhone(rawPhone: string): string | null {
  const compact = rawPhone.replace(/[\s-]/g, '').replace(/^\+?234(?=\d{10}$)/, '0');
  return /^0\d{10}$/.test(compact) ? compact : null;
}

const personNameField = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(120, 'Use at most 120 characters');

const emailAddressField = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);

const strongPasswordField = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Include a letter')
  .regex(/\d/, 'Include a number');

const otpCodeField = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');
const positiveKoboField = z.number().int().positive().max(1_000_000_000_00);
const entityIdField = z.string().uuid();

const nigerianPhoneField = z
  .string()
  .transform((value) => normalisePhone(value) ?? value)
  .pipe(z.string().regex(/^0\d{10}$/, 'Enter a valid Nigerian mobile number'));

export const registerSchema = z
  .object({
    firstName: personNameField,
    lastName: personNameField,
    email: emailAddressField,
    password: strongPasswordField,
    confirmPassword: z.string(),
  })
  .refine((payload) => payload.password === payload.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailAddressField,
  password: z.string().min(1, 'Enter your password').max(128),
  remember: z.boolean().default(false),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyEmailSchema = z.object({ email: emailAddressField, code: otpCodeField });
export const resendCodeSchema = z.object({ email: emailAddressField });
export const forgotPasswordSchema = z.object({ email: emailAddressField });

export const resetPasswordSchema = z
  .object({
    email: emailAddressField,
    code: otpCodeField,
    password: strongPasswordField,
    confirmPassword: z.string(),
  })
  .refine((payload) => payload.password === payload.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const setPasswordSchema = z
  .object({
    password: strongPasswordField,
    confirmPassword: z.string(),
  })
  .refine((payload) => payload.password === payload.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });
export type SetPasswordInput = z.infer<typeof setPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: strongPasswordField,
});

export const profileSchema = z.object({
  country: z.literal('NG', { message: 'Only Nigeria is available right now' }).optional(),
  phoneNumber: nigerianPhoneField.optional(),
  expectedSalaryDay: z.number().int().min(1).max(31).optional(),
  employerName: z.string().trim().min(2, 'Enter at least 2 characters').max(120).nullable().optional(),
  monthlySalaryKobo: positiveKoboField.nullable().optional(),
  emailNotifications: z.boolean().optional(),
  /** Per-category email switches for optional notifications; a missing key means on. */
  notificationPrefs: z.partialRecord(z.enum(OPTIONAL_NOTIFICATION_KINDS), z.boolean()).optional(),
  /** Required to change an existing phone number. */
  currentPassword: z.string().max(128).optional(),
});
export type ProfileInput = z.infer<typeof profileSchema>;

export const adminProfileSchema = z.object({
  firstName: personNameField,
  lastName: personNameField,
  phoneNumber: nigerianPhoneField.nullable(),
});
export type AdminProfileInput = z.infer<typeof adminProfileSchema>;

export const kycIdentitySchema = z.object({
  idType: z.enum(ID_TYPES),
  idNumber: z.string().regex(/^\d{11}$/, 'BVN and NIN are 11 digits'),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
});
export type KycIdentityInput = z.infer<typeof kycIdentitySchema>;

export const kycLivenessSchema = z.object({
  selfieImage: z.string().min(1000, 'Selfie image is missing').max(4_000_000, 'Selfie image is too large'),
  avatarImage: z
    .string()
    .max(80_000, 'Profile photo is too large')
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Profile photo is not valid')
    .optional(),
});

export const walletSchema = z.object({
  name: personNameField,
  category: z.enum(WALLET_CATEGORIES),
  targetKobo: positiveKoboField.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  color: z.enum(WALLET_COLORS).nullable().optional(),
});
export type WalletInput = z.infer<typeof walletSchema>;

export const walletWithdrawSchema = z.object({ amountKobo: positiveKoboField });

export const resolveAccountSchema = z.object({
  bankCode: z.string().min(2).max(10),
  accountNumber: z.string().regex(/^\d{10}$/, 'Account numbers are 10 digits'),
});

export const beneficiarySchema = resolveAccountSchema.extend({
  name: personNameField,
  category: z.enum(BENEFICIARY_CATEGORIES),
  narration: z.string().trim().max(100).nullable().optional(),
});
export type BeneficiaryInput = z.infer<typeof beneficiarySchema>;

export const beneficiaryUpdateSchema = z.object({
  name: personNameField.optional(),
  category: z.enum(BENEFICIARY_CATEGORIES).optional(),
  narration: z.string().trim().max(100).nullable().optional(),
});

export const ruleSchema = z
  .object({
    name: personNameField,
    destinationType: z.enum(DESTINATION_TYPES),
    destinationId: entityIdField,
    method: z.enum(RULE_METHODS),
    value: z.number().int().positive(),
    priority: z.number().int().min(1).max(10),
  })
  .refine((payload) => payload.method !== 'PERCENT' || payload.value <= 10_000, {
    path: ['value'],
    message: 'A percentage cannot exceed 100%',
  });
export type RuleInput = z.infer<typeof ruleSchema>;

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
});

export const adminPaymentQuerySchema = listQuerySchema.extend({
  /** A split run status, or NOT_SPLIT for a payment with no run. */
  status: z.string().max(30).optional(),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
});

export const auditQuerySchema = listQuerySchema.extend({ action: z.string().trim().max(60).optional() });

export const transactionQuerySchema = listQuerySchema.extend({
  kind: z.string().optional(),
  status: z.string().optional(),
  walletId: entityIdField.optional(),
  beneficiaryId: entityIdField.optional(),
  direction: z.enum(['in', 'out']).optional(),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
});

export const adminTestPayInSchema = z.object({
  userId: entityIdField,
  amountKobo: positiveKoboField,
  narration: z.string().max(100).optional(),
});

export const adminKycDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'ACTION_REQUIRED']),
  reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(300),
});

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiError {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export const supportRequestSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES),
  message: z
    .string()
    .trim()
    .min(10, 'Tell us a little more (at least 10 characters)')
    .max(2000, 'Keep it under 2,000 characters'),
});
export type SupportRequestInput = z.infer<typeof supportRequestSchema>;

export const METRIC_WINDOWS = ['7', '30', '90', 'all'] as const;
export const metricsQuerySchema = z.object({ window: z.enum(METRIC_WINDOWS).default('30') });
export type MetricWindow = (typeof METRIC_WINDOWS)[number];

export interface Metric {
  key: string;
  name: string;
  definition: string;
  owner: string;
  kind: 'rate' | 'count';
  numerator: number;
  denominator: number;
  value: number | null;
  goodWhen: 'higher' | 'lower';
  breakdown?: Record<string, number>;
}

export interface MetricsReport {
  window: MetricWindow;
  since: string | null;
  generatedAt: string;
  metrics: Metric[];
}
