import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { formatNaira } from '@paysplit/contracts';
import { EntityManager, In, IsNull, LessThan } from 'typeorm';
import { AppError, notFound } from '../../common/errors';
import { onceForKey } from '../../core/idempotency';
import { ENV, Env } from '../../config/env';
import { AuditService } from '../../core/audit.service';
import { JOB, JobsService } from '../../core/jobs.service';
import { LedgerService } from '../../core/ledger.service';
import { NotificationsService } from '../../core/notifications.service';
import { AfterCommit, TxService } from '../../core/tx.service';
import {
  Beneficiary,
  SalaryPayment,
  SplitRule,
  SplitRun,
  SplitRunItem,
  Transfer,
  User,
  Wallet,
} from '../../entities';
import { assertKycApproved } from '../onboarding/kyc-gate';
import { allocate } from './allocate';
import { transferReference } from './transfer-reference';

export interface PayInInput {
  userId: string;
  amountKobo: number;
  senderName: string | null;
  providerEventId: string;
  source: 'PROVIDER' | 'ADMIN_TEST';
  occurredAt: Date;
}

@Injectable()
export class SplitService implements OnModuleInit {
  private readonly logger = new Logger('Splits');
  constructor(
    private readonly tx: TxService,
    private readonly ledger: LedgerService,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    this.jobs.register(JOB.sweepUnsplit, () => this.sweep());
  }

  /** Books a confirmed salary credit. Called inside the provider-event transaction. */
  async recordPayIn(m: EntityManager, after: AfterCommit, input: PayInInput) {
    const payment = await m.getRepository(SalaryPayment).save(
      m.getRepository(SalaryPayment).create({
        userId: input.userId,
        source: input.source,
        providerEventId: input.providerEventId,
        amountKobo: input.amountKobo,
        senderName: input.senderName,
        receivedAt: input.occurredAt,
      }),
    );
    const salary = await this.ledger.salary(m, input.userId);
    const clearing = await this.ledger.clearing(m);
    await this.ledger.post(m, {
      reference: `PAYIN-${payment.id}`,
      userId: input.userId,
      kind: 'PAY_IN',
      amountKobo: input.amountKobo,
      status: 'SUCCESS',
      counterpartyName: input.senderName ?? 'Salary deposit',
      category: 'SALARY',
      memo: input.source === 'ADMIN_TEST' ? 'Test pay-in started by an admin' : null,
      salaryPaymentId: payment.id,
      postings: [
        { account: clearing, amountKobo: -input.amountKobo },
        { account: salary, amountKobo: input.amountKobo },
      ],
    });
    await this.notifications.notify(m, after, {
      userId: input.userId,
      kind: 'SALARY_RECEIVED',
      title: `Salary received: ${formatNaira(input.amountKobo)}`,
      body: `${formatNaira(input.amountKobo)} arrived in your salary account${input.senderName ? ` from ${input.senderName}` : ''}.`,
      link: '/dashboard',
      dedupeKey: `payin:${payment.id}`,
    });
    after(() => this.attemptAuto(payment.id));
    return payment;
  }

  /** Automatic split (FR-18): once per payment, claimed with a conditional update so retries cannot repeat it. */
  async attemptAuto(paymentId: string) {
    const claimed = await this.tx.manager
      .createQueryBuilder()
      .update(SalaryPayment)
      .set({ autoAttemptedAt: () => 'now()' })
      .where('id = :id AND auto_attempted_at IS NULL', { id: paymentId })
      .returning(['id', 'user_id'])
      .execute();
    if (!claimed.affected) return;
    const payment = await this.tx.manager.getRepository(SalaryPayment).findOneByOrFail({ id: paymentId });
    const user = await this.tx.manager.getRepository(User).findOneByOrFail({ id: payment.userId });
    let note: string | null = null;
    if (user.disabledAt) note = 'Not split automatically because the account is disabled.';
    else if (user.kycStatus !== 'APPROVED') note = 'Not split automatically because identity verification was not complete.';
    else if (!(await this.tx.manager.getRepository(SplitRule).exists({ where: { userId: user.id, status: 'ACTIVE', deletedAt: IsNull() } })))
      note = 'Not split automatically because there were no active rules.';
    if (note) {
      await this.tx.manager.getRepository(SalaryPayment).update({ id: paymentId }, { autoSplitNote: note });
      return;
    }
    try {
      await this.execute(paymentId, 'AUTO');
    } catch (err) {
      const msg = err instanceof AppError ? err.message : 'Automatic split failed. You can run it manually.';
      await this.tx.manager.getRepository(SalaryPayment).update({ id: paymentId }, { autoSplitNote: msg.slice(0, 300) });
      if (!(err instanceof AppError)) throw err;
    }
  }

  /** Oldest confirmed salary payment that has never been split. */
  private async nextUnsplit(m: EntityManager, userId: string) {
    return m
      .getRepository(SalaryPayment)
      .createQueryBuilder('p')
      .where('p.user_id = :userId', { userId })
      .andWhere('NOT EXISTS (SELECT 1 FROM split_runs r WHERE r.salary_payment_id = p.id)')
      .orderBy('p.received_at', 'ASC')
      .getOne();
  }

  async preview(user: User) {
    const m = this.tx.manager;
    const payment = await this.nextUnsplit(m, user.id);
    const rules = await m.getRepository(SplitRule).find({ where: { userId: user.id, status: 'ACTIVE', deletedAt: IsNull() } });
    const available = await this.ledger.balance(m, `user:${user.id}:salary`);
    if (!payment) return { eligible: false, reason: 'There is no unsplit salary payment right now.', availableKobo: available, items: [] };
    const names = await this.names(m, user.id);
    const { allocations, remainingKobo } = allocate(payment.amountKobo, available, rules);
    return {
      eligible: rules.length > 0 && user.kycStatus === 'APPROVED',
      reason: user.kycStatus !== 'APPROVED' ? 'Verify your identity first.' : rules.length === 0 ? 'Activate at least one rule first.' : null,
      salaryPaymentId: payment.id,
      salaryKobo: payment.amountKobo,
      availableKobo: available,
      remainingKobo,
      items: allocations.map((a) => ({
        ruleId: a.rule.id,
        ruleName: a.rule.name,
        destinationName: names.get(a.rule.destinationId) ?? '',
        destinationType: a.rule.destinationType,
        amountKobo: a.amountKobo,
        status: a.status,
      })),
    };
  }

  /** Manual run (FR-18) with an Idempotency-Key: a retried request returns the original result. */
  async runNow(user: User, key: string) {
    assertKycApproved(user);
    return onceForKey(this.tx.manager, user.id, key, 'POST /splits/run-now', async () => {
      const payment = await this.nextUnsplit(this.tx.manager, user.id);
      if (!payment) throw new AppError('NOTHING_TO_SPLIT', 'There is no unsplit salary to run right now.', 409);
      const run = await this.execute(payment.id, 'MANUAL', key);
      return { runId: run.id, status: run.status };
    }, async () => {
      const done = await this.tx.manager.getRepository(SplitRun).findOneBy({ userId: user.id, idempotencyKey: key });
      return done ? { runId: done.id, status: done.status } : null;
    });
  }

  private async names(m: EntityManager, userId: string) {
    const [w, b] = await Promise.all([
      m.getRepository(Wallet).find({ where: { userId } }),
      m.getRepository(Beneficiary).find({ where: { userId } }),
    ]);
    return new Map<string, string>([...w.map((x) => [x.id, x.name] as const), ...b.map((x) => [x.id, x.name] as const)]);
  }

  /**
   * Executes a split for one salary payment in a single transaction. The unique index on
   * split_runs.salary_payment_id guarantees one run per payment even under concurrent triggers.
   */
  async execute(paymentId: string, trigger: 'AUTO' | 'MANUAL', idempotencyKey: string | null = null): Promise<SplitRun> {
    return this.tx.run(async (m, after) => {
      const payment = await m.getRepository(SalaryPayment).findOneByOrFail({ id: paymentId });
      const userId = payment.userId;
      const salary = await this.ledger.salary(m, userId); // row lock: serialises splits per user
      if (await m.getRepository(SplitRun).exists({ where: { salaryPaymentId: paymentId } }))
        throw new AppError('ALREADY_SPLIT', 'This salary has already been split.', 409);
      const clearing = await this.ledger.clearing(m);
      const rules = await m.getRepository(SplitRule).find({ where: { userId, status: 'ACTIVE', deletedAt: IsNull() } });
      const wallets = new Map((await m.getRepository(Wallet).find({ where: { userId, archivedAt: IsNull() } })).map((w) => [w.id, w]));
      const bens = new Map((await m.getRepository(Beneficiary).find({ where: { userId, archivedAt: IsNull() } })).map((b) => [b.id, b]));
      const available = salary.balanceKobo;
      const { allocations } = allocate(payment.amountKobo, available, rules);

      const run = await m.getRepository(SplitRun).save(
        m.getRepository(SplitRun).create({ userId, salaryPaymentId: paymentId, trigger, baseKobo: payment.amountKobo, availableKobo: available, allocatedKobo: 0, status: 'PENDING', idempotencyKey }),
      );
      const sentToday = await this.sentToday(m, userId);
      let allocated = 0;
      let skipped = 0;
      const transfersToSend: string[] = [];

      // What was left when each rule's turn came, so a skipped rule can say exactly why.
      let leftAtTurn = Math.min(payment.amountKobo, available);
      for (const [position, a] of allocations.entries()) {
        const availableAtTurnKobo = leftAtTurn;
        if (a.status === 'ALLOCATE') leftAtTurn -= a.amountKobo;
        const snapshot = { name: a.rule.name, method: a.rule.method, value: a.rule.value, priority: a.rule.priority, availableAtTurnKobo };
        const base = { runId: run.id, ruleId: a.rule.id, ruleSnapshot: snapshot, destinationType: a.rule.destinationType, destinationId: a.rule.destinationId, amountKobo: a.amountKobo, position };
        const wallet = a.rule.destinationType === 'WALLET' ? wallets.get(a.rule.destinationId) : undefined;
        const ben = a.rule.destinationType === 'BENEFICIARY' ? bens.get(a.rule.destinationId) : undefined;
        const destinationName = wallet?.name ?? ben?.name ?? 'Removed destination';
        const items = m.getRepository(SplitRunItem);

        if (a.status === 'SKIPPED_INSUFFICIENT_FUNDS') {
          skipped++;
          await items.insert({ ...base, destinationName, status: 'SKIPPED_INSUFFICIENT_FUNDS', reason: `Skipped, insufficient funds: needs ${formatNaira(a.amountKobo)} but only ${formatNaira(availableAtTurnKobo)} was left` });
          continue;
        }
        if (!wallet && !ben) {
          await items.insert({ ...base, destinationName, status: 'FAILED', reason: 'Destination no longer exists' });
          continue;
        }
        if (wallet) {
          const walletAcc = await this.ledger.wallet(m, userId, wallet.id);
          await this.ledger.post(m, {
            reference: `SPLIT-${run.id}-${position}`,
            userId,
            kind: 'SPLIT_TO_WALLET',
            amountKobo: a.amountKobo,
            status: 'SUCCESS',
            counterpartyName: wallet.name,
            category: wallet.category,
            memo: a.rule.name,
            walletId: wallet.id,
            runId: run.id,
            postings: [
              { account: salary, amountKobo: -a.amountKobo },
              { account: walletAcc, amountKobo: a.amountKobo },
            ],
          });
          await items.insert({ ...base, destinationName, status: 'SUCCESS' });
          allocated += a.amountKobo;
          continue;
        }
        // Beneficiary: limits first, then commit the money out of the salary account and queue the transfer.
        const b = ben!;
        let limitReason: string | null = null;
        if (a.amountKobo > this.env.MAX_TRANSFER_KOBO) limitReason = `Above the ${formatNaira(this.env.MAX_TRANSFER_KOBO)} per-transfer limit`;
        else if (sentToday.value + a.amountKobo > this.env.DAILY_TRANSFER_LIMIT_KOBO) limitReason = `Above the ${formatNaira(this.env.DAILY_TRANSFER_LIMIT_KOBO)} daily transfer limit`;
        else if (!b.recipientCode) limitReason = 'Beneficiary is not set up for transfers';
        if (limitReason) {
          await items.insert({ ...base, destinationName, status: 'FAILED', reason: limitReason });
          continue;
        }
        const reference = transferReference(run.id, position);
        const ltx = await this.ledger.post(m, {
          reference: `SPLIT-${run.id}-${position}`,
          userId,
          kind: 'SPLIT_TO_BENEFICIARY',
          amountKobo: a.amountKobo,
          status: 'PENDING',
          counterpartyName: b.name,
          category: b.category,
          memo: a.rule.name,
          beneficiaryId: b.id,
          runId: run.id,
          postings: [
            { account: salary, amountKobo: -a.amountKobo },
            { account: clearing, amountKobo: a.amountKobo },
          ],
        });
        const item = await items.save(items.create({ ...base, destinationName, status: 'PENDING' }));
        const transfer = await m.getRepository(Transfer).save(
          m.getRepository(Transfer).create({ userId, beneficiaryId: b.id, runItemId: item.id, ledgerTransactionId: ltx.id, amountKobo: a.amountKobo, reference, status: 'PENDING' }),
        );
        await items.update({ id: item.id }, { transferId: transfer.id });
        await m.query(`UPDATE ledger_transactions SET transfer_id = $1 WHERE id = $2`, [transfer.id, ltx.id]);
        sentToday.value += a.amountKobo;
        allocated += a.amountKobo;
        transfersToSend.push(transfer.id);
      }

      const status = await this.computeRunStatus(m, run.id);
      await m.getRepository(SplitRun).update({ id: run.id }, { allocatedKobo: allocated, status, completedAt: status === 'PENDING' ? null : new Date() });
      await this.audit.log({ actorId: trigger === 'MANUAL' ? userId : null, userId, action: `split.run_${trigger.toLowerCase()}`, entity: 'split_run', entityId: run.id, meta: { allocated, skipped } }, m);
      await this.notifications.notify(m, after, {
        userId,
        kind: 'SPLIT_COMPLETED',
        title: `Salary split ${trigger === 'AUTO' ? 'ran automatically' : 'ran'}: ${formatNaira(allocated)} allocated`,
        body: `${allocations.length - skipped} of ${allocations.length} rules allocated money.${skipped ? ` ${skipped} skipped for insufficient funds.` : ''} The rest stays in your salary account.`,
        link: `/splits/${run.id}`,
        dedupeKey: `run:${run.id}`,
      });
      if (skipped)
        await this.notifications.notify(m, after, {
          userId,
          kind: 'INSUFFICIENT_FUNDS',
          title: `${skipped} split rule${skipped > 1 ? 's' : ''} skipped`,
          body: 'There was not enough money left for every rule. Check your rule amounts and priorities.',
          link: `/splits/${run.id}`,
          dedupeKey: `run-skip:${run.id}`,
        });
      for (const id of transfersToSend) after(() => this.jobs.enqueue(JOB.sendTransfer, { transferId: id }, { jobId: `transfer:${id}` }));
      return { ...run, allocatedKobo: allocated, status };
    });
  }

  private async sentToday(m: EntityManager, userId: string) {
    const r = await m.query(
      `SELECT COALESCE(SUM(amount_kobo),0)::bigint AS s FROM transfers WHERE user_id = $1 AND status NOT IN ('FAILED','REVERSED') AND created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos'`,
      [userId],
    );
    return { value: Number(r[0]?.s ?? 0) };
  }

  async computeRunStatus(m: EntityManager, runId: string) {
    const items = await m.getRepository(SplitRunItem).find({ where: { runId } });
    if (items.some((i) => i.status === 'PENDING')) return 'PENDING' as const;
    const ok = items.filter((i) => i.status === 'SUCCESS').length;
    if (items.length === 0 || ok === items.length) return items.length === 0 ? ('FAILED' as const) : ('SUCCESSFUL' as const);
    return ok === 0 ? ('FAILED' as const) : ('PARTIALLY_COMPLETED' as const);
  }

  async refreshRun(m: EntityManager, runId: string) {
    const status = await this.computeRunStatus(m, runId);
    const r = await m.query(
      `SELECT COALESCE(SUM(amount_kobo) FILTER (WHERE status IN ('SUCCESS','PENDING')),0)::bigint AS a FROM split_run_items WHERE run_id = $1`,
      [runId],
    );
    await m.getRepository(SplitRun).update({ id: runId }, { status, allocatedKobo: Number(r[0]?.a ?? 0), completedAt: status === 'PENDING' ? null : new Date() });
  }

  async listRuns(userId: string, page: number, pageSize: number) {
    const [runs, total] = await this.tx.manager.getRepository(SplitRun).findAndCount({ where: { userId }, order: { createdAt: 'DESC' }, skip: (page - 1) * pageSize, take: pageSize });
    const sums: Array<{ run_id: string; wallets: string; beneficiaries: string }> = runs.length
      ? await this.tx.manager.query(
          `SELECT run_id,
                  COALESCE(SUM(amount_kobo) FILTER (WHERE destination_type = 'WALLET' AND status = 'SUCCESS'), 0)::bigint AS wallets,
                  COALESCE(SUM(amount_kobo) FILTER (WHERE destination_type = 'BENEFICIARY' AND status NOT IN ('SKIPPED_INSUFFICIENT_FUNDS','FAILED')), 0)::bigint AS beneficiaries
             FROM split_run_items WHERE run_id = ANY($1) GROUP BY run_id`,
          [runs.map((r) => r.id)],
        )
      : [];
    const byRun = new Map(sums.map((r) => [r.run_id, r]));
    const items = runs.map((r) => ({
      ...r,
      toWalletsKobo: Number(byRun.get(r.id)?.wallets ?? 0),
      toBeneficiariesKobo: Number(byRun.get(r.id)?.beneficiaries ?? 0),
      remainingKobo: Math.max(0, r.baseKobo - r.allocatedKobo),
    }));
    return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  async getRun(userId: string, id: string) {
    const run = await this.tx.manager.getRepository(SplitRun).findOne({ where: { id, userId } });
    if (!run) throw notFound('Split run');
    const [items, payment] = await Promise.all([
      this.tx.manager.getRepository(SplitRunItem).find({ where: { runId: id }, order: { position: 'ASC' } }),
      this.tx.manager.getRepository(SalaryPayment).findOneBy({ id: run.salaryPaymentId }),
    ]);
    const transfers = await this.tx.manager.getRepository(Transfer).find({ where: { id: In(items.map((i) => i.transferId).filter(Boolean) as string[]) } });
    const tmap = new Map(transfers.map((t) => [t.id, t]));
    return {
      ...run,
      salaryPayment: payment && { id: payment.id, amountKobo: payment.amountKobo, receivedAt: payment.receivedAt, senderName: payment.senderName, source: payment.source },
      items: items.map((i) => ({ ...i, transfer: i.transferId ? { status: tmap.get(i.transferId)?.status, reference: tmap.get(i.transferId)?.reference, failureReason: tmap.get(i.transferId)?.failureReason } : null })),
    };
  }

  /** Missed-run handling: payments whose automatic attempt never happened (worker down, crash). */
  async sweep() {
    const missed = await this.tx.manager.getRepository(SalaryPayment).find({
      where: { autoAttemptedAt: IsNull(), createdAt: LessThan(new Date(Date.now() - 60_000)) },
      take: 100,
    });
    for (const p of missed) {
      await this.attemptAuto(p.id).catch((e) => this.logger.warn(`sweep ${p.id}: ${e instanceof Error ? e.message : e}`));
    }
  }
}
