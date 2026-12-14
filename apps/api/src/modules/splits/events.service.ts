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
    if (id) await this.jobs.enqueue(JOB.processEvent, { eventId: id }, { jobId: `evt:${id}` });
    else {
      const existing = await this.tx.manager.getRepository(ProviderEvent).findOneByOrFail({ provider, eventKey });
      // A redelivery of an event we stored but never finished (queue was down, worker crashed): process it now.
      // process() claims the event atomically, so a second job for an event that is already done is a no-op.
      if (!existing.processedAt)
        await this.jobs.enqueue(JOB.processEvent, { eventId: existing.id }, { jobId: `evt:${existing.id}:redelivery:${Date.now()}` });
      return existing.id;
    }
    return id;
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
            await this.finish(e.id, `No collection account for customer ${evt.customerRef}`);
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
          await this.accounts.markAssigned(evt.customerRef, { accountNumber: evt.accountNumber, accountName: evt.accountName, bankName: evt.bankName });
          break;
        case 'collection_account.failed':
          await this.accounts.markFailed(evt.customerRef, evt.reason);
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
