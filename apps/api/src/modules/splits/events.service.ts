import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { AppError } from '../../common/errors';
import { returnedRows } from '../../common/pagination';
import { JOB, JobsService } from '../../core/jobs.service';
import { ProvidersService } from '../../core/providers.service';
import { TxService } from '../../core/tx.service';
import { CollectionAccount, ProviderEvent, User } from '../../entities';
import type { NormalisedEvent } from '../../providers/ports';
import { AccountService } from '../onboarding/account.service';
import { SplitService } from './split.service';
import { TransfersService } from './transfers.service';

const ABANDON_AFTER_DAYS = 7;

/**
 * Webhook pipeline: verify signature on raw bytes → store once (unique provider+event key) → 200 fast →
 * process in a job. Duplicate deliveries are no-ops. An admin test pay-in enters the same pipeline.
 */
@Injectable()
export class EventsService implements OnModuleInit {
  private readonly logger = new Logger('ProviderEvents');
  constructor(
    private readonly tx: TxService,
    private readonly jobs: JobsService,
    private readonly providers: ProvidersService,
    private readonly splits: SplitService,
    private readonly transfers: TransfersService,
    private readonly accounts: AccountService,
  ) {}

  onModuleInit() {
    this.jobs.register(JOB.processEvent, (d: { eventId: string }) => this.process(d.eventId));
    this.jobs.register(JOB.sweepEvents, () => this.sweep());
  }

  /**
   * Durable recovery from our own database: any stored event that was never finished (queue was down,
   * worker killed mid-job, customer or account not recorded yet) is processed again, without waiting for
   * the provider to redeliver. Safe to run concurrently and repeatedly: process() claims an event atomically.
   * An event that is still unrecoverable after a week is closed with a visible reason instead of retried forever.
   */
  async sweep(minAgeMs = 60_000) {
    const abandoned = await this.tx.manager.query(
      `UPDATE provider_events SET processed_at = now(), error = left('Abandoned after ' || $1::int || ' days: ' || coalesce(error, 'never processed'), 500)
       WHERE processed_at IS NULL AND created_at < now() - ($1::int || ' days')::interval RETURNING id`,
      [ABANDON_AFTER_DAYS],
    );
    if (returnedRows(abandoned).length) this.logger.warn(`abandoned ${returnedRows(abandoned).length} unrecoverable provider event(s)`);
    const due = await this.tx.manager
      .getRepository(ProviderEvent)
      .createQueryBuilder('e')
      .where('e.processed_at IS NULL')
      .andWhere(`e.created_at < now() - (:ms || ' milliseconds')::interval`, { ms: String(minAgeMs) })
      .orderBy('e.created_at', 'ASC')
      .limit(100)
      .getMany();
    for (const e of due) await this.process(e.id).catch((err) => this.logger.warn(`sweep ${e.id}: ${err instanceof Error ? err.message : err}`));
  }

  /** Leaves the event unprocessed, with a reason, so the sweep tries again. */
  private async defer(id: string, reason: string) {
    await this.tx.manager.getRepository(ProviderEvent).update({ id }, { error: reason.slice(0, 500) });
  }

  async ingest(providerName: string, raw: Buffer | undefined, headers: Record<string, string | string[] | undefined>) {
    const provider = this.providers.paymentByName(providerName);
    if (!provider || !raw) throw new AppError('NOT_FOUND', 'Not found', 404);
    if (!provider.verifyWebhook(raw, headers)) throw new AppError('BAD_SIGNATURE', 'Invalid signature', 401);
    let evt: NormalisedEvent;
    try {
      evt = provider.parseWebhook(raw);
    } catch {
      throw new AppError('BAD_PAYLOAD', 'Unreadable payload', 400);
    }
    await this.store(providerName, evt.eventKey, evt.type, JSON.parse(raw.toString('utf8')));
  }

  /** Stores the event once and queues processing. Returns the event id. */
  async store(provider: string, eventKey: string, type: string, payload: Record<string, unknown>) {
    const res = await this.tx.manager
      .createQueryBuilder()
      .insert()
      .into(ProviderEvent)
      // jsonb columns typed as Record<string, unknown> do not satisfy TypeORM's deep-partial type; the value is bound as a parameter.
      .values({ provider, eventKey, type, payload } as QueryDeepPartialEntity<ProviderEvent>)
      .orIgnore()
      .returning(['id'])
      .execute();
    const id: string | undefined = res.raw?.[0]?.id;
    if (id) await this.enqueueProcessing(id, `evt:${id}`);
    else {
      const existing = await this.tx.manager.getRepository(ProviderEvent).findOneByOrFail({ provider, eventKey });
      // A redelivery of an event we stored but never finished (queue was down, worker crashed): process it now.
      // process() claims the event atomically, so a second job for an event that is already done is a no-op.
      if (!existing.processedAt) await this.enqueueProcessing(existing.id, `evt:${existing.id}:redelivery:${Date.now()}`);
      return existing.id;
    }
    return id;
  }

  /**
   * The event is already stored, so a queue failure must not fail the webhook: acknowledging it is safe
   * because the recovery sweep processes stored events that never finished.
   */
  private async enqueueProcessing(eventId: string, jobId: string) {
    try {
      await this.jobs.enqueue(JOB.processEvent, { eventId }, { jobId });
    } catch (err) {
      this.logger.warn(`event ${eventId} stored but not processed yet (${err instanceof Error ? err.message : err}); the sweep will retry`);
    }
  }

  private normalise(e: ProviderEvent): NormalisedEvent {
    if (e.provider === 'admin-test') {
      const p = e.payload as any;
      return { ...p, occurredAt: new Date(p.occurredAt) } as NormalisedEvent;
    }
    const provider = this.providers.paymentByName(e.provider);
    if (!provider) throw new Error(`No provider ${e.provider}`);
    return provider.parseWebhook(Buffer.from(JSON.stringify(e.payload)));
  }

  async process(eventId: string) {
    const e = await this.tx.manager.getRepository(ProviderEvent).findOneBy({ id: eventId });
    if (!e || e.processedAt) return;
    const evt = this.normalise(e);
    try {
      switch (evt.type) {
        case 'collection.received': {
          const acc = await this.tx.manager.getRepository(CollectionAccount).findOneBy({ providerCustomerCode: evt.customerRef });
          if (!acc) {
            await this.defer(e.id, `No collection account for customer ${evt.customerRef} yet`);
            return;
          }
          if (!Number.isSafeInteger(evt.amountKobo) || evt.amountKobo <= 0) {
            await this.finish(e.id, 'Invalid amount');
            return;
          }
          await this.tx.run(async (m, after) => {
            // Claim the event inside the same transaction as the money, so it is booked exactly once.
            const claimed = await m.query(`UPDATE provider_events SET processed_at = now() WHERE id = $1 AND processed_at IS NULL RETURNING id`, [e.id]);
            if (!returnedRows(claimed).length) return;
            const user = await m.getRepository(User).findOneByOrFail({ id: acc.userId });
            await this.splits.recordPayIn(m, after, {
              userId: user.id,
              amountKobo: evt.amountKobo,
              senderName: evt.senderName,
              providerEventId: e.id,
              source: e.provider === 'admin-test' ? 'ADMIN_TEST' : 'PROVIDER',
              occurredAt: evt.occurredAt,
            });
          });
          return;
        }
        case 'transfer.succeeded':
          await this.transfers.apply(evt.reference, { state: 'success', providerRef: null }, 'webhook');
          break;
        case 'transfer.failed':
        case 'transfer.reversed':
          await this.transfers.apply(evt.reference, { state: 'failed', providerRef: null, reason: evt.reason ?? (evt.type === 'transfer.reversed' ? 'Transfer reversed by the bank' : 'Transfer failed'), reversed: evt.type === 'transfer.reversed' }, 'webhook');
          break;
        case 'collection_account.assigned':
          // The provider can announce the account before provisioning has saved the customer reference.
          if (!(await this.accounts.markAssigned(evt.customerRef, { accountNumber: evt.accountNumber, accountName: evt.accountName, bankName: evt.bankName }))) {
            await this.defer(e.id, `Collection account for customer ${evt.customerRef} not recorded yet`);
            return;
          }
          break;
        case 'collection_account.failed':
          if (!(await this.accounts.markFailed(evt.customerRef, evt.reason))) {
            await this.defer(e.id, `Collection account for customer ${evt.customerRef} not recorded yet`);
            return;
          }
          break;
        case 'ignored':
          break;
      }
      await this.finish(e.id, null);
    } catch (err) {
      await this.tx.manager.getRepository(ProviderEvent).update({ id: e.id }, { error: (err instanceof Error ? err.message : String(err)).slice(0, 500) });
      this.logger.error(`event ${e.id} failed: ${err instanceof Error ? err.message : err}`);
      throw err; // retried by the queue
    }
  }

  private async finish(id: string, error: string | null) {
    await this.tx.manager.getRepository(ProviderEvent).update({ id }, { processedAt: new Date(), error });
  }
}
