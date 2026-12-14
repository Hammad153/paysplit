import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { ENV, Env } from '../config/env';

type Handler = (data: any) => Promise<void>;

const ENQUEUE_TIMEOUT_MS = 5_000;

export const JOB = {
  processEvent: 'process-provider-event',
  sweepEvents: 'sweep-provider-events',
  sendTransfer: 'send-transfer',
  sendEmail: 'send-email',
  createCollectionAccount: 'create-collection-account',
  sweepUnsplit: 'sweep-unsplit-salaries',
  reconcileTransfers: 'reconcile-transfers',
  upcomingSalaryReminders: 'upcoming-salary-reminders',
  monthlySummary: 'monthly-summary',
} as const;

/**
 * One BullMQ queue with named jobs. Every handler is idempotent; jobs retry with exponential backoff and
 * land in the failed set (dead-letter) after the last attempt. In APP_ENV=test handlers run inline so
 * tests are deterministic.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<string, Handler>();
  private queue?: Queue;
  private worker?: Worker;
  private connection?: IORedis;
  private producerConnection?: IORedis;
  readonly inline: boolean;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.inline = env.APP_ENV === 'test';
  }

  register(name: string, handler: Handler) {
    this.handlers.set(name, handler);
  }

  private conn() {
    this.connection ??= new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null, family: 0 });
    return this.connection;
  }

  /**
   * Producers get their own connection that gives up quickly. The worker connection must retry forever
   * (BullMQ requires it), but a request that only wants to queue a job must fail fast during an outage so the
   * durable record we already stored can be picked up by the recovery sweeps later.
   */
  private producer() {
    this.producerConnection ??= new IORedis(this.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3_000,
      retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
      family: 0,
    });
    this.producerConnection.on('error', () => undefined);
    return this.producerConnection;
  }

  private q() {
    this.queue ??= new Queue('paysplit', { connection: this.producer() });
    return this.queue;
  }

  async enqueue(name: string, data: Record<string, unknown>, opts: { jobId?: string; delayMs?: number; attempts?: number } = {}) {
    if (this.inline) {
      const h = this.handlers.get(name);
      if (!h) throw new Error(`No handler for ${name}`);
      await h(data);
      return;
    }
    const added = this.q().add(name, data, {
      // BullMQ reserves ':' in custom ids.
      jobId: opts.jobId?.replace(/:/g, '_'),
      delay: opts.delayMs,
      attempts: opts.attempts ?? 6,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: 1000,
      removeOnFail: false,
    });
    added.catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Job queue is unavailable')), ENQUEUE_TIMEOUT_MS);
    });
    try {
      await Promise.race([added, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Runs a job handler directly (used by tests and by boot-time sweeps). */
  async runNow(name: string, data: Record<string, unknown> = {}) {
    const h = this.handlers.get(name);
    if (!h) throw new Error(`No handler for ${name}`);
    await h(data);
  }

  async onApplicationBootstrap() {
    if (this.inline || !this.env.RUN_JOBS) return;
    this.worker = new Worker(
      'paysplit',
      async (job: Job) => {
        const h = this.handlers.get(job.name);
        if (!h) throw new Error(`No handler for ${job.name}`);
        await h(job.data);
      },
      { connection: this.conn(), concurrency: 5 },
    );
    this.worker.on('failed', (job, err) =>
      this.logger.warn(`job ${job?.name} ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`),
    );
    const q = this.q();
    await q.upsertJobScheduler('sweep', { every: 5 * 60_000 }, { name: JOB.sweepUnsplit });
    await q.upsertJobScheduler('sweep-events', { every: 5 * 60_000 }, { name: JOB.sweepEvents });
    await q.upsertJobScheduler('reconcile', { every: 10 * 60_000 }, { name: JOB.reconcileTransfers });
    await q.upsertJobScheduler('reminders', { pattern: '0 8 * * *', tz: 'Africa/Lagos' }, { name: JOB.upcomingSalaryReminders });
    await q.upsertJobScheduler('monthly', { pattern: '0 9 1 * *', tz: 'Africa/Lagos' }, { name: JOB.monthlySummary });
    // Free hosting sleeps; catch up on anything missed while we were down.
    await q.add(JOB.sweepUnsplit, {}, { removeOnComplete: true });
    await q.add(JOB.sweepEvents, {}, { removeOnComplete: true });
    await q.add(JOB.reconcileTransfers, {}, { removeOnComplete: true });
    this.logger.log('worker started');
  }

  async health(): Promise<boolean> {
    if (this.inline) return true;
    try {
      return (await Promise.race([this.producer().ping(), new Promise<string>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3_000))])) === 'PONG';
    } catch {
      return false;
    }
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
    this.connection?.disconnect();
    this.producerConnection?.disconnect();
  }
}
