import { z } from 'zod';

const stringBool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((flag) => flag === 'true');

const envSchema = z
  .object({
    APP_ENV: z.enum(['local', 'test', 'staging', 'production']),
    PORT: z.coerce.number().default(4100),
    DATABASE_URL: z.string().url(),
    DATABASE_SSL: stringBool,
    REDIS_URL: z.string().url(),
    WEB_ORIGIN: z.string().url(),
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
    DATA_ENCRYPTION_KEY: z
      .string()
      .refine((raw) => Buffer.from(raw, 'base64').length === 32, 'DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded'),
    ADMIN_EMAIL: z.string().email().optional(),
    ADMIN_PASSWORD: z.string().min(12).optional(),
    COOKIE_DOMAIN: z.string().optional(),
    PROXY_SECRET: z.string().min(32, 'PROXY_SECRET must be at least 32 characters').optional(),
    PAYMENT_PROVIDER: z.enum(['paystack', 'noop']).default('paystack'),
    PAYSTACK_SECRET_KEY: z.string().optional(),
    PAYSTACK_PREFERRED_BANK: z.string().default('test-bank'),
    KYC_PROVIDER: z.enum(['dojah', 'noop']).default('dojah'),
    DOJAH_APP_ID: z.string().optional(),
    DOJAH_SECRET_KEY: z.string().optional(),
    DOJAH_BASE_URL: z.string().url().default('https://sandbox.dojah.io'),
    MAIL_PROVIDER: z.enum(['resend', 'smtp', 'log']).default('resend'),
    RESEND_API_KEY: z.string().optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().default(465),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default('PaySplit <onboarding@resend.dev>'),
    SENTRY_DSN: z.string().optional(),
    RUN_JOBS: z
      .enum(['true', 'false'])
      .default('true')
      .transform((flag) => flag === 'true'),
    // Browser acceptance runs share one client address, so they switch the limiter off. Refused when deployed.
    DISABLE_RATE_LIMIT: z
      .enum(['true', 'false'])
      .default('false')
      .transform((flag) => flag === 'true'),
    MAX_TRANSFER_KOBO: z.coerce.number().int().default(500_000_000),
    DAILY_TRANSFER_LIMIT_KOBO: z.coerce.number().int().default(1_000_000_000),
  })
  .superRefine((config, ctx) => {
    if (config.PAYMENT_PROVIDER === 'paystack' && !config.PAYSTACK_SECRET_KEY) {
      ctx.addIssue({ code: 'custom', path: ['PAYSTACK_SECRET_KEY'], message: 'required when PAYMENT_PROVIDER=paystack' });
    }
    if (config.KYC_PROVIDER === 'dojah' && (!config.DOJAH_APP_ID || !config.DOJAH_SECRET_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['DOJAH_SECRET_KEY'], message: 'DOJAH_APP_ID and DOJAH_SECRET_KEY are required when KYC_PROVIDER=dojah' });
    }
    if (config.MAIL_PROVIDER === 'resend' && !config.RESEND_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'required when MAIL_PROVIDER=resend' });
    }
    if (config.MAIL_PROVIDER === 'smtp') {
      for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'] as const)
        if (!config[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when MAIL_PROVIDER=smtp` });
    }

    // PaySplit only ever runs against provider sandboxes: no configuration may move real money.
    const deployed = config.APP_ENV === 'staging' || config.APP_ENV === 'production';
    const paystackKey = config.PAYSTACK_SECRET_KEY;
    if (config.PAYMENT_PROVIDER === 'paystack' && paystackKey) {
      if (/^sk_live_/.test(paystackKey))
        ctx.addIssue({ code: 'custom', path: ['PAYSTACK_SECRET_KEY'], message: 'live keys are refused: PaySplit runs on the Paystack sandbox only (use an sk_test_ key)' });
      else if (deployed && !paystackKey.startsWith('sk_test_'))
        ctx.addIssue({ code: 'custom', path: ['PAYSTACK_SECRET_KEY'], message: 'deployed environments require a Paystack test key (sk_test_...)' });
    }
    if (config.KYC_PROVIDER === 'dojah' && new URL(config.DOJAH_BASE_URL).hostname !== 'sandbox.dojah.io')
      ctx.addIssue({ code: 'custom', path: ['DOJAH_BASE_URL'], message: 'only the Dojah sandbox (sandbox.dojah.io) is allowed' });
    if (deployed) {
      if (config.DISABLE_RATE_LIMIT) ctx.addIssue({ code: 'custom', path: ['DISABLE_RATE_LIMIT'], message: 'rate limiting cannot be disabled in deployed environments' });
      if (config.PAYMENT_PROVIDER === 'noop') ctx.addIssue({ code: 'custom', path: ['PAYMENT_PROVIDER'], message: 'the noop payment adapter is not allowed in deployed environments' });
      if (config.KYC_PROVIDER === 'noop') ctx.addIssue({ code: 'custom', path: ['KYC_PROVIDER'], message: 'the noop KYC adapter is not allowed in deployed environments' });
      if (config.MAIL_PROVIDER === 'log') ctx.addIssue({ code: 'custom', path: ['MAIL_PROVIDER'], message: 'the log mail adapter is not allowed in deployed environments (use smtp or resend)' });
    }
  });

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

/** Validates environment variables at startup so misconfigured deployments fail fast. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cachedEnv && source === process.env) {
    return cachedEnv;
  }

  if (source === process.env && !source.APP_ENV) {
    try {
      process.loadEnvFile?.();
    } catch {
      // No local .env file; production and CI provide environment variables directly.
    }
  }

  const nonEmptyEntries = Object.entries(source).filter(([, value]) => value !== '');
  const parsed = envSchema.safeParse(Object.fromEntries(nonEmptyEntries));

  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  if (source === process.env) {
    cachedEnv = parsed.data;
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
