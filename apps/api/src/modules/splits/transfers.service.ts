import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { formatNaira } from '@paysplit/contracts';
import { In, IsNull, LessThan } from 'typeorm';
import { returnedRows } from '../../common/pagination';
import { JOB, JobsService } from '../../core/jobs.service';
import { LedgerService } from '../../core/ledger.service';
import { NotificationsService } from '../../core/notifications.service';
import { ProvidersService } from '../../core/providers.service';
import { TxService } from '../../core/tx.service';
import { Beneficiary, LedgerTransaction, SplitRunItem, Transfer, User } from '../../entities';
import type { TransferOutcome } from '../../providers/ports';
import { SplitService } from './split.service';

const MAX_ATTEMPTS = 5;
const minutes = (n: number) => new Date(Date.now() + n * 60_000);

/**
 * Payout state machine: PENDING → PROCESSING → SUCCESS | FAILED (reversed into the salary account).
 * A call that times out becomes UNCONFIRMED and is reconciled with the provider before any retry,
 * so a slow network can never cause a double payment. The provider reference is our idempotency key.
 */
@Injectable()
export class TransfersService implements OnModuleInit {
  private readonly logger = new Logger('Transfers');
  constructor(
    private readonly tx: TxService,
    private readonly jobs: JobsService,
    private readonly providers: ProvidersService,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationsService,
    private readonly splits: SplitService,
  ) {}

  onModuleInit() {
    this.jobs.register(JOB.sendTransfer, (d: { transferId: string }) => this.send(d.transferId));
    this.jobs.register(JOB.reconcileTransfers, () => this.reconcile());
  }

  async send(transferId: string) {
    // A queued payout must not leave once the account is disabled: return the money instead of sending it.
    const queued = await this.tx.manager.getRepository(Transfer).findOneBy({ id: transferId, status: 'PENDING' });
    if (queued && (await this.tx.manager.getRepository(User).findOneBy({ id: queued.userId }))?.disabledAt) {
      await this.tx.run(async (m, after) => {
        const t = await m.getRepository(Transfer).findOne({ where: { id: transferId, status: 'PENDING' }, lock: { mode: 'pessimistic_write' } });
        if (t) await this.fail(m, after, t, 'Not sent because the account was disabled', 'FAILED');
      });
      return;
    }
    const claimed = await this.tx.manager.query(
      `UPDATE transfers SET status = 'PROCESSING', attempts = attempts + 1, next_check_at = now() + interval '2 minutes', updated_at = now() WHERE id = $1 AND status = 'PENDING' RETURNING id`,
      [transferId],
    );
    if (!returnedRows(claimed).length) return;
    const t = await this.tx.manager.getRepository(Transfer).findOneByOrFail({ id: transferId });
    const [b, user] = await Promise.all([
      this.tx.manager.getRepository(Beneficiary).findOneByOrFail({ id: t.beneficiaryId }),
      this.tx.manager.getRepository(User).findOneByOrFail({ id: t.userId }),
    ]);
    const outcome = await this.providers
      .paymentFor(user)
      .transfer({ amountKobo: t.amountKobo, recipientCode: b.recipientCode!, reference: t.reference, narration: (b.narration ?? 'PaySplit salary split').slice(0, 100) });
    await this.apply(t.reference, outcome, 'send');
  }

  /** Single entry point for every outcome: API response, webhook, or reconciliation. Idempotent. */
  async apply(reference: string, outcome: TransferOutcome, source: 'send' | 'webhook' | 'reconcile') {
    const resend = await this.tx.run(async (m, after) => {
      const t = await m.getRepository(Transfer).createQueryBuilder('t').setLock('pessimistic_write').where('t.reference = :reference', { reference }).getOne();
      if (!t) {
        this.logger.warn(`outcome for unknown transfer ${reference}`);
        return false;
      }
      if (t.status === 'SUCCESS' || t.status === 'FAILED' || t.status === 'REVERSED') {
        // Only an explicit reversal can undo a success; a late or out-of-order "failed" event must not
        // refund money that was actually paid out.
        if (!(t.status === 'SUCCESS' && source === 'webhook' && outcome.state === 'failed' && outcome.reversed)) return false;
      }
      const providerRef = 'providerRef' in outcome ? outcome.providerRef : null;
      switch (outcome.state) {
        case 'success':
          await m.getRepository(Transfer).update({ id: t.id }, { status: 'SUCCESS', providerRef: providerRef ?? t.providerRef, nextCheckAt: null, failureReason: null });
          await m.getRepository(LedgerTransaction).update({ id: t.ledgerTransactionId }, { status: 'SUCCESS' });
          if (t.runItemId) await m.getRepository(SplitRunItem).update({ id: t.runItemId }, { status: 'SUCCESS', reason: null });
          await this.notifications.notify(m, after, {
            userId: t.userId,
            kind: 'DISBURSEMENT_RECEIPT',
            title: `Sent ${formatNaira(t.amountKobo)}`,
            body: `Your split transfer ${t.reference} was delivered.`,
            link: `/transactions/${t.ledgerTransactionId}`,
            dedupeKey: `receipt:${t.id}`,
          });
          break;
        case 'failed':
          await this.fail(m, after, t, outcome.reason, t.status === 'SUCCESS' ? 'REVERSED' : 'FAILED');
          break;
        case 'pending':
          await m.getRepository(Transfer).update({ id: t.id }, { status: 'PROCESSING', providerRef: providerRef ?? t.providerRef, nextCheckAt: minutes(10) });
          break;
        case 'unknown':
          await m.getRepository(Transfer).update({ id: t.id }, { status: 'UNCONFIRMED', failureReason: outcome.reason.slice(0, 300), nextCheckAt: minutes(2) });
          await m.getRepository(LedgerTransaction).update({ id: t.ledgerTransactionId }, { status: 'RETRYING' });
          break;
        case 'not_found':
          // The provider never received it: safe to send again with the same reference.
          if (t.attempts >= MAX_ATTEMPTS) {
            // The provider may still settle an earlier attempt, so do not refund automatically (that could
            // pay twice). Keep it unconfirmed and keep checking; support resolves it from the admin console.
            await m.getRepository(Transfer).update({ id: t.id }, { status: 'UNCONFIRMED', failureReason: 'Held for review: provider has no record after several attempts', nextCheckAt: minutes(60) });
            await m.getRepository(LedgerTransaction).update({ id: t.ledgerTransactionId }, { status: 'RETRYING' });
            break;
          }
          await m.getRepository(Transfer).update({ id: t.id }, { status: 'PENDING', nextCheckAt: null });
          await m.getRepository(LedgerTransaction).update({ id: t.ledgerTransactionId }, { status: 'RETRYING' });
          await this.notifications.notify(m, after, {
            userId: t.userId,
            kind: 'TRANSFER_RETRYING',
            title: 'Retrying a transfer',
            body: `We are retrying your ${formatNaira(t.amountKobo)} transfer ${t.reference}.`,
            link: `/transactions/${t.ledgerTransactionId}`,
            dedupeKey: `retry:${t.id}:${t.attempts}`,
          });
          return true;
      }
      if (t.runItemId) {
        const item = await m.getRepository(SplitRunItem).findOneByOrFail({ id: t.runItemId });
        await this.splits.refreshRun(m, item.runId);
      }
      return false;
    });
    if (resend) await this.jobs.enqueue(JOB.sendTransfer, { transferId: (await this.tx.manager.getRepository(Transfer).findOneByOrFail({ reference })).id }, { jobId: `transfer:${reference}:${Date.now()}` });
  }

  private async fail(m: import('typeorm').EntityManager, after: import('../../core/tx.service').AfterCommit, t: Transfer, reason: string, status: 'FAILED' | 'REVERSED') {
    await m.getRepository(Transfer).update({ id: t.id }, { status, failureReason: reason.slice(0, 300), nextCheckAt: null });
    await m.getRepository(LedgerTransaction).update({ id: t.ledgerTransactionId }, { status: 'FAILED' });
    if (t.runItemId) await m.getRepository(SplitRunItem).update({ id: t.runItemId }, { status: 'FAILED', reason: reason.slice(0, 300) });
    // Put the money back in the salary account with its own, visible ledger transaction.
    const salary = await this.ledger.salary(m, t.userId);
    const clearing = await this.ledger.clearing(m);
    const ben = await m.getRepository(Beneficiary).findOneBy({ id: t.beneficiaryId });
    await this.ledger.post(m, {
      reference: `REV-${t.reference}`,
      userId: t.userId,
      kind: 'TRANSFER_REVERSAL',
      amountKobo: t.amountKobo,
      status: 'SUCCESS',
      counterpartyName: ben?.name ?? 'Beneficiary',
      category: ben?.category ?? 'OTHER',
      memo: `Returned: ${reason}`.slice(0, 300),
      beneficiaryId: t.beneficiaryId,
      transferId: t.id,
      postings: [
        { account: clearing, amountKobo: -t.amountKobo },
        { account: salary, amountKobo: t.amountKobo },
      ],
    });
    await this.notifications.notify(m, after, {
      userId: t.userId,
      kind: 'TRANSFER_FAILED',
      title: `Transfer of ${formatNaira(t.amountKobo)} did not go through`,
      body: `${reason}. The money is back in your salary account.`,
      link: `/transactions/${t.ledgerTransactionId}`,
      dedupeKey: `failed:${t.id}`,
    });
  }

  /** Every 10 minutes: ask the provider about anything not final, instead of guessing. */
  async reconcile() {
    const due = await this.tx.manager.getRepository(Transfer).find({
      where: [
        { status: In(['PROCESSING', 'UNCONFIRMED']), nextCheckAt: LessThan(new Date()) },
        // Claimed by a worker that died before recording any outcome (or rows from before next_check_at was set on claim).
        { status: 'PROCESSING', nextCheckAt: IsNull(), updatedAt: LessThan(new Date(Date.now() - 5 * 60_000)) },
        { status: 'PENDING', createdAt: LessThan(new Date(Date.now() - 5 * 60_000)) },
      ],
      take: 100,
    });
    for (const t of due) {
      try {
        if (t.status === 'PENDING') {
          await this.jobs.enqueue(JOB.sendTransfer, { transferId: t.id }, { jobId: `transfer:${t.id}:sweep:${Date.now()}` });
          continue;
        }
        const user = await this.tx.manager.getRepository(User).findOneByOrFail({ id: t.userId });
        const outcome = await this.providers.paymentFor(user).getTransfer(t.reference);
        if (outcome.state === 'pending' || outcome.state === 'unknown') {
          await this.tx.manager.getRepository(Transfer).update({ id: t.id }, { nextCheckAt: minutes(10) });
          continue;
        }
        await this.apply(t.reference, outcome, 'reconcile');
      } catch (err) {
        this.logger.warn(`reconcile ${t.reference}: ${err instanceof Error ? err.message : err}`);
      }
    }
  }
}
