import 'reflect-metadata';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { ENV, loadEnv, type Env } from '../../src/config/env';
import { dataSourceOptions } from '../../src/database/data-source';
import { CollectionAccount, User } from '../../src/entities';
import { AuthService } from '../../src/modules/auth/auth.service';
import { PaystackPaymentProvider } from '../../src/providers/paystack.provider';
import { PAYMENT_PROVIDER, type Bank, type CollectionAccountResult, type TransferOutcome } from '../../src/providers/ports';

export const TEST_DB_URL = 'postgres://paysplit:paysplit@localhost:55440/paysplit_test';
/** Random per run: only this process can sign webhooks the app accepts. Never a real Paystack key. */
export const WEBHOOK_SECRET = `sk_test_e2e_${randomBytes(24).toString('hex')}`;

/**
 * Test environment built in code (no .env is read). PAYMENT_PROVIDER=paystack so the REAL Paystack
 * verifyWebhook/parseWebhook run on the raw bytes; every outbound Paystack call is replaced by
 * FakePaystackProvider below, so nothing leaves the machine. APP_ENV=test makes jobs run inline (no worker).
 */
export interface BootOptions {
  /**
   * Use the real BullMQ queue and worker (against an isolated Redis database) instead of inline job execution.
   * Runs as APP_ENV=local, the only mode other than test where local adapters are allowed.
   */
  realQueue?: boolean;
  /** With realQueue: start the worker (default) or only the producer side. */
  runJobs?: boolean;
  /** Migrate and empty the database first (default). Pass false to attach a second app to existing data. */
  prepare?: boolean;
}

export const QUEUE_REDIS_URL = 'redis://localhost:6390/5';

export function testEnv(options: BootOptions = {}): Record<string, string> {
  return {
    APP_ENV: options.realQueue ? 'local' : 'test',
    DATABASE_URL: TEST_DB_URL,
    DATABASE_SSL: 'false',
    REDIS_URL: options.realQueue ? QUEUE_REDIS_URL : 'redis://localhost:6390',
    WEB_ORIGIN: 'http://localhost:3100',
    SESSION_SECRET: randomBytes(32).toString('hex'),
    DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    PAYMENT_PROVIDER: 'paystack',
    PAYSTACK_SECRET_KEY: WEBHOOK_SECRET,
    KYC_PROVIDER: 'noop',
    MAIL_PROVIDER: 'log',
    RUN_JOBS: options.realQueue && options.runJobs !== false ? 'true' : 'false',
  };
}

/** Refuses anything but a local *_test database, then migrates it and empties every table. */
export async function prepareDatabase(url: string) {
  const u = new URL(url);
  if (!['localhost', '127.0.0.1'].includes(u.hostname) || !u.pathname.endsWith('_test'))
    throw new Error(`Refusing to use ${u.hostname}${u.pathname}: e2e tests only run against a local *_test database`);
  const admin = new DataSource({ type: 'postgres', url: url.replace(/\/[^/]+$/, '/postgres') });
  await admin.initialize();
  const dbName = u.pathname.slice(1);
  const exists: unknown[] = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!exists.length) await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
  await admin.destroy();

  const ds = new DataSource(dataSourceOptions(url, false));
  await ds.initialize();
  await ds.runMigrations();
  const tables: { tablename: string }[] = await ds.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'migrations'`);
  // TRUNCATE does not fire the row-level append-only triggers, so ledger/audit tables can be reset between runs.
  if (tables.length) await ds.query(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
  await ds.destroy();
}

type OutcomeFn = (reference: string) => TransferOutcome;

/** Paystack adapter with the real webhook verification/parsing and in-memory payouts (no network). */
export class FakePaystackProvider extends PaystackPaymentProvider {
  readonly transferCalls: string[] = [];
  /** Per-reference override; anything else stays pending at the provider (PROCESSING on our side). */
  readonly transferOutcomes = new Map<string, OutcomeFn>();
  readonly verifyOutcomes = new Map<string, OutcomeFn>();

  constructor(secret: string) {
    super(secret, 'test-bank');
  }
  async createCollectionAccount(): Promise<CollectionAccountResult> {
    const n = String(Math.floor(1e9 + Math.random() * 8e9));
    return { customerRef: `CUS_${n}`, accountNumber: n, accountName: 'PAYSPLIT/TEST', bankName: 'Test Bank', ready: true };
  }
  async listBanks(): Promise<Bank[]> {
    return [{ code: '058', name: 'Guaranty Trust Bank' }];
  }
  async resolveAccount(_bankCode: string, accountNumber: string) {
    return { accountName: `TEST ACCOUNT ${accountNumber.slice(-4)}` };
  }
  async createRecipient(input: { accountNumber: string }) {
    return { recipientCode: `RCP_test_${input.accountNumber}` };
  }
  async transfer(input: { reference: string }): Promise<TransferOutcome> {
    this.transferCalls.push(input.reference);
    return this.transferOutcomes.get(input.reference)?.(input.reference) ?? { state: 'pending', providerRef: `TRF_${input.reference}` };
  }
  async getTransfer(reference: string): Promise<TransferOutcome> {
    return this.verifyOutcomes.get(reference)?.(reference) ?? { state: 'pending', providerRef: `TRF_${reference}` };
  }
}

export interface Harness {
  app: INestApplication;
  ds: DataSource;
  provider: FakePaystackProvider;
  env: Env;
  close(): Promise<void>;
}

/** Boots the real AppModule (all modules, guards, filters, TypeORM, ledger) with only the payment adapter swapped. */
export async function bootApp(options: BootOptions = {}): Promise<Harness> {
  const saved = { ...process.env };
  Object.assign(process.env, testEnv(options));
  // A copy of process.env is parsed (and so not cached), letting one test file boot apps with different settings.
  const env = loadEnv({ ...process.env });
  if (options.prepare !== false) await prepareDatabase(env.DATABASE_URL);
  const provider = new FakePaystackProvider(WEBHOOK_SECRET);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
    .overrideProvider(PAYMENT_PROVIDER)
    .useValue(provider)
    // loadEnv() caches the first process.env it parses; each booted app must see its own settings.
    .overrideProvider(ENV)
    .useValue(env)
    .compile();
  // Same request pipeline as src/bootstrap.ts that matters here: raw body for signatures, cookies, proxy trust.
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: false });
  app.set('trust proxy', 1);
  app.use(cookieParser());
  await app.init();
  return {
    app,
    ds: app.get(DataSource),
    provider,
    env,
    async close() {
      await app.close();
      process.env = saved;
    },
  };
}

let ipCounter = 0;
/**
 * A distinct client address per request. run-now is throttled to 5 a minute per client; each simulated
 * request here stands for a separate client, so the throttle does not mask the behaviour under test.
 */
export function nextIp() {
  ipCounter++;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

export interface TestUser {
  user: User;
  cookie: string;
  customerCode: string;
}

/** A verified customer with a session and an active dedicated account, created directly (signup is not under test). */
export async function createUser(h: Harness, kycStatus: User['kycStatus'] = 'APPROVED'): Promise<TestUser> {
  const repo = h.ds.getRepository(User);
  const user = await repo.save(
    repo.create({
      email: `e2e-${randomUUID()}@example.test`,
      passwordHash: null,
      firstName: 'Test',
      lastName: 'Person',
      emailVerifiedAt: new Date(),
      role: 'USER',
      kycStatus,
    }),
  );
  const customerCode = `CUS_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await h.ds.getRepository(CollectionAccount).insert({
    userId: user.id,
    provider: 'paystack',
    providerCustomerCode: customerCode,
    accountNumber: String(Math.floor(1e9 + Math.random() * 8e9)),
    accountName: 'PAYSPLIT/TEST PERSON',
    bankName: 'Test Bank',
    status: 'ACTIVE',
  });
  const { token } = await h.app.get(AuthService).createSession(user.id, { ip: null, userAgent: 'e2e' });
  return { user, cookie: `ps_session=${token}`, customerCode };
}

/** Authenticated API call with the CSRF header and a fresh client address. */
export function api(h: Harness, u: TestUser) {
  const agent = request(h.app.getHttpServer());
  const wrap = (t: request.Test) => t.set('Cookie', u.cookie).set('X-Requested-With', 'paysplit').set('X-Forwarded-For', nextIp());
  return {
    get: (path: string) => wrap(agent.get(path)),
    post: (path: string, body?: object, headers: Record<string, string> = {}) => wrap(agent.post(path)).set(headers).send(body ?? {}),
    patch: (path: string, body?: object) => wrap(agent.patch(path)).send(body ?? {}),
    delete: (path: string) => wrap(agent.delete(path)),
  };
}

export function sign(raw: string, secret = WEBHOOK_SECRET) {
  return createHmac('sha512', secret).update(Buffer.from(raw, 'utf8')).digest('hex');
}

/** Posts a Paystack webhook with the exact bytes that were signed. */
export function postWebhook(h: Harness, raw: string, signature = sign(raw)) {
  return request(h.app.getHttpServer())
    .post('/webhooks/payments/paystack')
    .set('Content-Type', 'application/json')
    .set('x-paystack-signature', signature)
    .send(raw);
}

let chargeSeq = 1_000_000;
export function chargeSuccess(customerCode: string, amountKobo: number, paidAt = new Date()) {
  const id = ++chargeSeq;
  return JSON.stringify({
    event: 'charge.success',
    data: {
      id,
      reference: `ref_${id}`,
      amount: amountKobo,
      channel: 'dedicated_nuban',
      paid_at: paidAt.toISOString(),
      customer: { customer_code: customerCode },
      authorization: { sender_name: 'Fictional Employer Ltd' },
    },
  });
}

export function transferEvent(event: 'transfer.success' | 'transfer.failed' | 'transfer.reversed', reference: string, reason?: string) {
  return JSON.stringify({ event, data: { reference, reason: reason ?? null } });
}
