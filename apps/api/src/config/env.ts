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
    MAIL_PROVIDER: z.enum(['resend', 'log']).default('resend'),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().default('PaySplit <onboarding@resend.dev>'),
    SENTRY_DSN: z.string().optional(),
    RUN_JOBS: z
      .enum(['true', 'false'])
      .default('true')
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
    if (config.APP_ENV === 'production') {
      const usesNoop = config.PAYMENT_PROVIDER === 'noop' || config.KYC_PROVIDER === 'noop' || config.MAIL_PROVIDER === 'log';
      if (usesNoop) {
        ctx.addIssue({ code: 'custom', path: ['APP_ENV'], message: 'production refuses noop/log providers' });
      }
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
