import { Injectable } from '@nestjs/common';
import { formatDate, formatNaira, nextSalaryDate, salaryCycle } from '@paysplit/contracts';
import PDFDocument from 'pdfkit';
import { Brackets, IsNull } from 'typeorm';
import { AppError, notFound } from '../../common/errors';
import { allocate } from '../splits/allocate';
import { summariseStatement, type KindStatusSum } from './statement-totals';
import { likeEscape, paginate } from '../../common/pagination';
import { TxService } from '../../core/tx.service';
import {
  AuditLog,
  Beneficiary,
  CollectionAccount,
  LedgerAccount,
  LedgerTransaction,
  Notification,
  SalaryPayment,
  SplitRule,
  SplitRun,
  Transfer,
  User,
  Wallet,
} from '../../entities';

export interface TxFilter {
  page: number;
  pageSize: number;
  search?: string;
  kind?: string;
  status?: string;
  walletId?: string;
  beneficiaryId?: string;
  direction?: 'in' | 'out';
  from?: string;
  to?: string;
}

const EXPORT_CAP = 10_000;
const OUT_KINDS = ['SPLIT_TO_WALLET', 'SPLIT_TO_BENEFICIARY'];
const IN_KINDS = ['PAY_IN', 'TRANSFER_REVERSAL', 'WALLET_TO_SALARY'];

/** Quotes a CSV cell and neutralises spreadsheet formulas. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

@Injectable()
export class ActivityService {
  constructor(private readonly tx: TxService) {}

  private query(userId: string, f: Omit<TxFilter, 'page' | 'pageSize'>) {
    const qb = this.tx.manager.getRepository(LedgerTransaction).createQueryBuilder('t').where('t.user_id = :userId', { userId });
    if (f.kind) qb.andWhere('t.kind = :kind', { kind: f.kind });
    if (f.status) qb.andWhere('t.status = :status', { status: f.status });
    if (f.walletId) qb.andWhere('t.wallet_id = :walletId', { walletId: f.walletId });
    if (f.beneficiaryId) qb.andWhere('t.beneficiary_id = :beneficiaryId', { beneficiaryId: f.beneficiaryId });
    if (f.direction === 'in') qb.andWhere('t.kind IN (:...k)', { k: f.walletId ? ['SPLIT_TO_WALLET'] : IN_KINDS });
    if (f.direction === 'out') qb.andWhere('t.kind IN (:...k)', { k: f.walletId ? ['WALLET_TO_SALARY'] : OUT_KINDS });
    if (f.from) qb.andWhere(`t.created_at >= (:from::date AT TIME ZONE 'Africa/Lagos')`, { from: f.from });
    if (f.to) qb.andWhere(`t.created_at < ((:to::date + 1) AT TIME ZONE 'Africa/Lagos')`, { to: f.to });
    if (f.search)
      qb.andWhere(
        new Brackets((w) => w.where('t.counterparty_name ILIKE :s', { s: likeEscape(f.search!) }).orWhere('t.reference ILIKE :s').orWhere('t.memo ILIKE :s')),
      );
    return qb.orderBy('t.created_at', 'DESC').addOrderBy('t.id', 'DESC');
  }

  async list(userId: string, f: TxFilter) {
    const [items, total] = await this.query(userId, f).skip((f.page - 1) * f.pageSize).take(f.pageSize).getManyAndCount();
    return paginate(items.map((t) => this.view(t)), total, f.page, f.pageSize);
  }

  view(t: LedgerTransaction) {
    const direction = IN_KINDS.includes(t.kind) ? 'in' : 'out';
    return { ...t, direction };
  }

  async get(userId: string, id: string) {
    const t = await this.tx.manager.getRepository(LedgerTransaction).findOne({ where: { id, userId } });
    if (!t) throw notFound('Transaction');
    const [transfer, beneficiary, run] = await Promise.all([
      t.transferId ? this.tx.manager.getRepository(Transfer).findOneBy({ id: t.transferId }) : null,
      t.beneficiaryId ? this.tx.manager.getRepository(Beneficiary).findOneBy({ id: t.beneficiaryId }) : null,
      t.runId ? this.tx.manager.getRepository(SplitRun).findOneBy({ id: t.runId }) : null,
    ]);
    return {
      ...this.view(t),
      transfer: transfer && { reference: transfer.reference, status: transfer.status, failureReason: transfer.failureReason, attempts: transfer.attempts, updatedAt: transfer.updatedAt },
      beneficiary: beneficiary && { name: beneficiary.name, bankName: beneficiary.bankName, accountLast4: beneficiary.accountNumber.slice(-4), accountName: beneficiary.accountName },
      run: run && { id: run.id, trigger: run.trigger, status: run.status },
    };
  }

  async dashboard(user: User) {
    const m = this.tx.manager;
    const [salaryAcc, walletAccs, wallets, rules, account, lastPayment, recent, flow, totals] = await Promise.all([
      m.getRepository(LedgerAccount).findOneBy({ code: `user:${user.id}:salary` }),
      m.getRepository(LedgerAccount).find({ where: { userId: user.id, kind: 'WALLET' } }),
      m.getRepository(Wallet).find({ where: { userId: user.id, archivedAt: IsNull() }, order: { createdAt: 'ASC' } }),
      m.getRepository(SplitRule).find({ where: { userId: user.id, deletedAt: IsNull() } }),
      m.getRepository(CollectionAccount).findOneBy({ userId: user.id }),
      m.getRepository(SalaryPayment).findOne({ where: { userId: user.id }, order: { receivedAt: 'DESC' } }),
      this.list(user.id, { page: 1, pageSize: 5 }),
      m.query(
        `SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'Africa/Lagos'), 'YYYY-MM') AS month,
                COALESCE(SUM(amount_kobo) FILTER (WHERE kind = 'SPLIT_TO_WALLET'), 0)::bigint AS wallets,
                COALESCE(SUM(amount_kobo) FILTER (WHERE kind = 'SPLIT_TO_BENEFICIARY' AND status <> 'FAILED'), 0)::bigint AS beneficiaries,
                COALESCE(SUM(amount_kobo) FILTER (WHERE kind = 'PAY_IN'), 0)::bigint AS salary
           FROM ledger_transactions WHERE user_id = $1 AND created_at > now() - interval '9 months'
          GROUP BY 1 ORDER BY 1`,
        [user.id],
      ) as Promise<Array<{ month: string; wallets: string; beneficiaries: string; salary: string }>>,
      // All-time figures from authoritative records: confirmed salary receipts, and run items that actually succeeded.
      m.query(
        `SELECT (SELECT COALESCE(SUM(amount_kobo),0) FROM salary_payments WHERE user_id = $1)::bigint AS received,
                (SELECT COALESCE(SUM(i.amount_kobo),0) FROM split_run_items i JOIN split_runs r ON r.id = i.run_id
                  WHERE r.user_id = $1 AND i.status = 'SUCCESS')::bigint AS allocated`,
        [user.id],
      ) as Promise<Array<{ received: string; allocated: string }>>,
    ]);
    const balances = new Map(walletAccs.map((a) => [a.walletId, a.balanceKobo]));
    const active = rules.filter((r) => r.status === 'ACTIVE');
    const baseline = lastPayment?.amountKobo ?? 0;
    // Same allocation function as the real split, so the dashboard never promises what a run would skip.
    const fits = allocate(baseline, baseline, active).allocations.filter((a) => a.status === 'ALLOCATE');
    const planned = fits.reduce((s, a) => s + a.amountKobo, 0);
    const toWallets = fits.filter((a) => a.rule.destinationType === 'WALLET').reduce((s, a) => s + a.amountKobo, 0);
    return {
      salaryBalanceKobo: salaryAcc?.balanceKobo ?? 0,
      collectionAccount: account && { accountNumber: account.accountNumber, bankName: account.bankName, accountName: account.accountName, status: account.status },
      totalInWalletsKobo: wallets.reduce((s, w) => s + (balances.get(w.id) ?? 0), 0),
      walletCount: wallets.length,
      walletsWithTarget: wallets.filter((w) => w.targetKobo).length,
      activeRuleCount: active.length,
      totalSalaryReceivedKobo: Number(totals[0]?.received ?? 0),
      totalAllocatedKobo: Number(totals[0]?.allocated ?? 0),
      lastSalaryKobo: baseline,
      plannedAllocationKobo: planned,
      partition: { baselineKobo: baseline, walletsKobo: toWallets, beneficiariesKobo: planned - toWallets, remainingKobo: Math.max(0, baseline - planned) },
      salaryCycle: (() => {
        const c = salaryCycle(user.expectedSalaryDay ?? null, lastPayment?.receivedAt ?? null);
        return { status: c.status, expectedDate: c.expectedDate.toISOString(), nextExpectedDate: c.nextExpectedDate.toISOString() };
      })(),
      nextSalaryDate: user.expectedSalaryDay ? nextSalaryDate(user.expectedSalaryDay).toISOString() : null,
      wallets: wallets.slice(0, 4).map((w) => ({ id: w.id, name: w.name, category: w.category, color: w.color, balanceKobo: balances.get(w.id) ?? 0, targetKobo: w.targetKobo })),
      cashFlow: flow.map((r) => ({ month: r.month, walletsKobo: Number(r.wallets), beneficiariesKobo: Number(r.beneficiaries), salaryKobo: Number(r.salary) })),
      recent: recent.items,
    };
  }

  /** Totals come from SQL over the same filter as the rows, so they are never capped by the export limit. */
  async statementTotals(userId: string, f: Omit<TxFilter, 'page' | 'pageSize'>) {
    const raw = await this.query(userId, f)
      .orderBy()
      .select('t.kind', 'kind')
      .addSelect('t.status', 'status')
      .addSelect('COALESCE(SUM(t.amount_kobo), 0)', 'sum')
      .addSelect('COUNT(*)', 'count')
      .groupBy('t.kind')
      .addGroupBy('t.status')
      .getRawMany<{ kind: string; status: string; sum: string; count: string }>();
    const rows: KindStatusSum[] = raw.map((r) => ({ kind: r.kind, status: r.status, sumKobo: Number(r.sum), count: Number(r.count) }));
    return summariseStatement(rows);
  }

  async statementCsv(userId: string, f: Omit<TxFilter, 'page' | 'pageSize'>) {
    const [rows, totals] = await Promise.all([this.query(userId, f).take(EXPORT_CAP + 1).getMany(), this.statementTotals(userId, f)]);
    const cut = rows.length > EXPORT_CAP;
    const header = ['Date', 'Reference', 'Type', 'Destination / source', 'Category', 'Status', 'Direction', 'Amount (NGN)'];
    const lines = rows.slice(0, EXPORT_CAP).map((t) => {
      const v = this.view(t);
      return [formatDate(t.createdAt, true), t.reference, t.kind, t.counterpartyName, t.category, t.status, v.direction, (t.amountKobo / 100).toFixed(2)].map(csvCell).join(',');
    });
    if (cut) lines.push(csvCell(`Export limited to the first ${EXPORT_CAP} rows. Narrow the date range for the rest.`));
    const naira = (kobo: number) => (kobo / 100).toFixed(2);
    const summary = [
      ['Summary (successful transactions only)', ''],
      ['Salary received', naira(totals.salaryReceivedKobo)],
      ['Allocated to wallets', naira(totals.allocatedToWalletsKobo)],
      ['Transferred to beneficiaries', naira(totals.transferredToBeneficiariesKobo)],
      ['Moved from wallets to salary account', naira(totals.walletToSalaryKobo)],
      ['Reversed transfers', naira(totals.reversedKobo)],
      ['Pending (not included above)', naira(totals.pendingKobo)],
      ['Failed (not included above)', naira(totals.failedKobo)],
      ['Transactions in period', String(totals.count)],
    ].map((r) => r.map(csvCell).join(','));
    return [header.map(csvCell).join(','), ...lines, '', ...summary].join('\r\n');
  }

  private pdf(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.fontSize(18).fillColor('#0f172a').text('PaySplit', { continued: false });
      doc.moveDown(0.5);
      build(doc);
      doc.end();
    });
  }

  async statementPdf(user: User, f: Omit<TxFilter, 'page' | 'pageSize'>) {
    const [rows, totals] = await Promise.all([this.query(user.id, f).take(2000).getMany(), this.statementTotals(user.id, f)]);
    return this.pdf((doc) => {
      doc.fontSize(12).fillColor('#334155').text(`Statement for ${user.firstName} ${user.lastName}`);
      doc.text(`Period: ${f.from ?? 'start'} to ${f.to ?? formatDate(new Date())}`);
      doc.moveDown(0.5).fontSize(10).fillColor('#0f172a');
      doc.text(`Salary received: ${formatNaira(totals.salaryReceivedKobo)}`);
      doc.text(`Allocated to wallets: ${formatNaira(totals.allocatedToWalletsKobo)}`);
      doc.text(`Transferred to beneficiaries: ${formatNaira(totals.transferredToBeneficiariesKobo)}`);
      doc.text(`Moved from wallets to salary account: ${formatNaira(totals.walletToSalaryKobo)}`);
      doc.text(`Pending: ${formatNaira(totals.pendingKobo)}   Failed: ${formatNaira(totals.failedKobo)}   (neither is included in the totals above)`);
      doc.text(`${totals.count} transaction(s) in this period`);
      doc.moveDown();
      doc.fontSize(9);
      for (const t of rows) {
        const v = this.view(t);
        doc.fillColor('#0f172a').text(
          `${formatDate(t.createdAt, true)}   ${t.reference}   ${t.counterpartyName}   ${t.status}   ${v.direction === 'in' ? '+' : '-'}${formatNaira(t.amountKobo)}`,
        );
      }
      if (rows.length === 2000) doc.moveDown().text('Limited to 2,000 rows. Use CSV or a shorter period for more.');
    });
  }

  async receiptPdf(user: User, id: string) {
    const t = await this.get(user.id, id);
    if (t.status !== 'SUCCESS') throw new AppError('RECEIPT_UNAVAILABLE', 'A receipt is only available for successful transactions.', 409);
    return this.pdf((doc) => {
      doc.fontSize(14).fillColor('#0f172a').text('Transaction receipt');
      doc.moveDown();
      const line = (k: string, v: string) => doc.fontSize(11).fillColor('#64748b').text(k, { continued: true }).fillColor('#0f172a').text(`  ${v}`);
      line('Reference', t.reference);
      line('Date', formatDate(t.createdAt, true));
      line('Type', t.kind.replace(/_/g, ' ').toLowerCase());
      line('Amount', formatNaira(t.amountKobo));
      line('Status', t.status);
      line(t.direction === 'in' ? 'From' : 'To', t.counterpartyName);
      if (t.beneficiary) line('Bank', `${t.beneficiary.bankName} •••• ${t.beneficiary.accountLast4}`);
      if (t.transfer) line('Transfer reference', t.transfer.reference);
      if (t.memo) line('Note', t.memo);
      doc.moveDown().fontSize(9).fillColor('#94a3b8').text(`Account holder: ${user.firstName} ${user.lastName}`);
    });
  }

  async notifications(userId: string, filter: 'all' | 'unread' | 'read', page: number, pageSize: number) {
    const where = { userId, ...(filter === 'unread' ? { readAt: IsNull() } : {}) };
    const qb = this.tx.manager.getRepository(Notification).createQueryBuilder('n').where('n.user_id = :userId', { userId });
    if (filter === 'unread') qb.andWhere('n.read_at IS NULL');
    if (filter === 'read') qb.andWhere('n.read_at IS NOT NULL');
    const [items, total] = await qb.orderBy('n.created_at', 'DESC').skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    const unread = await this.tx.manager.getRepository(Notification).count({ where: { ...where, readAt: IsNull() } });
    return { ...paginate(items.map(({ dedupeKey: _d, emailStatus: _e, ...n }) => n), total, page, pageSize), unread };
  }

  async markRead(userId: string, ids: string[] | 'all') {
    const qb = this.tx.manager.createQueryBuilder().update(Notification).set({ readAt: () => 'now()' }).where('user_id = :userId AND read_at IS NULL', { userId });
    if (ids !== 'all') qb.andWhere('id IN (:...ids)', { ids: ids.length ? ids : ['00000000-0000-0000-0000-000000000000'] });
    await qb.execute();
  }

  /** Personal data export: explicit allowlist of the person's own records (no hashes, tokens or provider codes). */
  async exportData(user: User) {
    const m = this.tx.manager;
    const [wallets, beneficiaries, rules, runs, transactions, notifications, audit] = await Promise.all([
      m.getRepository(Wallet).find({ where: { userId: user.id } }),
      m.getRepository(Beneficiary).find({ where: { userId: user.id } }),
      m.getRepository(SplitRule).find({ where: { userId: user.id } }),
      m.getRepository(SplitRun).find({ where: { userId: user.id } }),
      m.getRepository(LedgerTransaction).find({ where: { userId: user.id }, order: { createdAt: 'DESC' }, take: EXPORT_CAP }),
      m.getRepository(Notification).find({ where: { userId: user.id }, take: 2000, order: { createdAt: 'DESC' } }),
      m.getRepository(AuditLog).find({ where: { userId: user.id }, take: 2000, order: { createdAt: 'DESC' } }),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      profile: { email: user.email, firstName: user.firstName, lastName: user.lastName, country: user.country, phoneNumber: user.phoneNumber, expectedSalaryDay: user.expectedSalaryDay, kycStatus: user.kycStatus, createdAt: user.createdAt },
      wallets: wallets.map(({ id, name, category, color, targetKobo, description, createdAt, archivedAt }) => ({ id, name, category, color, targetKobo, description, createdAt, archivedAt })),
      beneficiaries: beneficiaries.map(({ id, name, category, bankName, accountNumber, accountName, narration, createdAt, archivedAt }) => ({ id, name, category, bankName, accountNumber, accountName, narration, createdAt, archivedAt })),
      rules: rules.map(({ id, name, destinationType, destinationId, method, value, priority, status, createdAt, deletedAt }) => ({ id, name, destinationType, destinationId, method, value, priority, status, createdAt, deletedAt })),
      splitRuns: runs,
      transactions: transactions.map((t) => ({ id: t.id, reference: t.reference, kind: t.kind, amountKobo: t.amountKobo, status: t.status, counterpartyName: t.counterpartyName, category: t.category, createdAt: t.createdAt })),
      notifications: notifications.map((n) => ({ kind: n.kind, title: n.title, body: n.body, createdAt: n.createdAt, readAt: n.readAt })),
      activityLog: audit.map((a) => ({ action: a.action, createdAt: a.createdAt })),
      note: transactions.length === EXPORT_CAP ? `Transactions limited to the latest ${EXPORT_CAP}.` : undefined,
    };
  }
}
