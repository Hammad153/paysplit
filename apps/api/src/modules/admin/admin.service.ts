import { Injectable } from '@nestjs/common';
import type { AdminProfileInput } from '@paysplit/contracts';
import { randomUUID } from 'node:crypto';
import { In, IsNull } from 'typeorm';
import { AppError, notFound } from '../../common/errors';
import { likeEscape, paginate } from '../../common/pagination';
import { AuditService } from '../../core/audit.service';
import { TxService } from '../../core/tx.service';
import {
  AuditLog,
  Beneficiary,
  CollectionAccount,
  KycCheck,
  LedgerAccount,
  SalaryPayment,
  Session,
  SplitRule,
  SplitRun,
  Transfer,
  User,
  Wallet,
} from '../../entities';
import { KycService } from '../onboarding/kyc.service';
import { EventsService } from '../splits/events.service';

const userView = (u: User) => ({
  id: u.id,
  email: u.email,
  firstName: u.firstName,
  lastName: u.lastName,
  role: u.role,
  kycStatus: u.kycStatus,
  phoneNumber: u.phoneNumber,
  emailVerified: Boolean(u.emailVerifiedAt),
  disabled: Boolean(u.disabledAt),
  createdAt: u.createdAt,
});

/** Admin views. Admins see operational data, never password hashes, tokens or full identity numbers. */
@Injectable()
export class AdminService {
  constructor(
    private readonly tx: TxService,
    private readonly audit: AuditService,
    private readonly kyc: KycService,
    private readonly events: EventsService,
  ) {}

  private async scopedUserIds(admin: User): Promise<string[]> {
    const rows = await this.tx.manager.getRepository(User).createQueryBuilder('u').select('u.id', 'id').where("u.role = 'USER'").getRawMany<{ id: string }>();
    return rows.map((r) => r.id);
  }

  private async assertInScope(admin: User, userId: string) {
    const ok = await this.tx.manager.getRepository(User).createQueryBuilder('u').where("u.id = :userId AND u.role = 'USER'", { userId }).getExists();
    if (!ok) throw notFound('User');
  }

  async stats(admin: User) {
    const ids = await this.scopedUserIds(admin);
    const none = ['00000000-0000-0000-0000-000000000000'];
    const [row] = await this.tx.manager.query(
      `SELECT (SELECT count(*) FROM users WHERE id = ANY($1))::int AS users,
             (SELECT count(*) FROM users WHERE id = ANY($1) AND kyc_status='APPROVED')::int AS verified,
             (SELECT count(*) FROM users WHERE id = ANY($1) AND kyc_status IN ('PENDING_REVIEW','ACTION_REQUIRED'))::int AS kyc_attention,
             (SELECT count(*) FROM split_rules WHERE user_id = ANY($1) AND status='ACTIVE' AND deleted_at IS NULL)::int AS active_rules,
             (SELECT COALESCE(sum(amount_kobo),0) FROM salary_payments WHERE user_id = ANY($1) AND source = 'PROVIDER')::bigint AS salary_kobo,
             (SELECT count(*) FROM split_runs WHERE user_id = ANY($1))::int AS runs,
             (SELECT count(*) FROM split_runs WHERE user_id = ANY($1) AND status IN ('FAILED','PARTIALLY_COMPLETED'))::int AS runs_attention,
             (SELECT count(*) FROM transfers WHERE user_id = ANY($1) AND status IN ('PENDING','PROCESSING','UNCONFIRMED'))::int AS transfers_open,
             (SELECT count(*) FROM provider_events WHERE error IS NOT NULL)::int AS event_errors`,
      [ids.length ? ids : none],
    );
    return {
      users: row.users,
      verifiedUsers: row.verified,
      unverifiedUsers: row.users - row.verified,
      kycNeedsAttention: row.kyc_attention,
      activeRules: row.active_rules,
      salaryReceivedKobo: Number(row.salary_kobo),
      splitRuns: row.runs,
      runsNeedAttention: row.runs_attention,
      openTransfers: row.transfers_open,
      eventErrors: row.event_errors,
    };
  }

  async updateOwnProfile(admin: User, input: AdminProfileInput, ip: string | null) {
    return this.tx.run(async (m) => {
      const changed = (['firstName', 'lastName', 'phoneNumber'] as const).filter((k) => admin[k] !== input[k]);
      await m.getRepository(User).update({ id: admin.id }, input);
      // Field names only: the phone number is personal data and stays out of the log.
      await this.audit.log({ actorId: admin.id, userId: admin.id, action: 'admin.profile_updated', entity: 'user', entityId: admin.id, ip, meta: { changed } }, m);
      return { firstName: input.firstName, lastName: input.lastName, phoneNumber: input.phoneNumber };
    });
  }

  async users(admin: User, q: { page: number; pageSize: number; search?: string; kycStatus?: string }) {
    const qb = this.tx.manager.getRepository(User).createQueryBuilder('u').where("u.role = 'USER'");
    if (q.search) qb.andWhere("(u.email ILIKE :s OR (u.first_name || ' ' || u.last_name) ILIKE :s)", { s: likeEscape(q.search) });
    // NOT_APPROVED backs the board's "Unverified" filter: anyone whose identity is not yet approved.
    if (q.kycStatus === 'NOT_APPROVED') qb.andWhere("u.kyc_status <> 'APPROVED'");
    else if (q.kycStatus) qb.andWhere('u.kyc_status = :k', { k: q.kycStatus });
    const [items, total] = await qb.orderBy('u.created_at', 'DESC').skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return paginate(items.map(userView), total, q.page, q.pageSize);
  }

  async user(admin: User, id: string) {
    await this.assertInScope(admin, id);
    const m = this.tx.manager;
    const u = await m.getRepository(User).findOne({ where: { id, role: 'USER' } });
    if (!u) throw notFound('User');
    const [account, kyc, wallets, bens, rules, runs, payments, salaryAcc, walletAccs] = await Promise.all([
      m.getRepository(CollectionAccount).findOneBy({ userId: id }),
      m.getRepository(KycCheck).find({ where: { userId: id }, order: { createdAt: 'DESC' }, take: 5 }),
      m.getRepository(Wallet).find({ where: { userId: id, archivedAt: IsNull() } }),
      m.getRepository(Beneficiary).find({ where: { userId: id, archivedAt: IsNull() } }),
      m.getRepository(SplitRule).find({ where: { userId: id, deletedAt: IsNull() }, order: { priority: 'ASC' } }),
      m.getRepository(SplitRun).find({ where: { userId: id }, order: { createdAt: 'DESC' }, take: 20 }),
      m.getRepository(SalaryPayment).find({ where: { userId: id }, order: { receivedAt: 'DESC' }, take: 20 }),
      m.getRepository(LedgerAccount).findOneBy({ code: `user:${id}:salary` }),
      m.getRepository(LedgerAccount).find({ where: { userId: id, kind: 'WALLET' } }),
    ]);
    const bal = new Map(walletAccs.map((a) => [a.walletId, a.balanceKobo]));
    return {
      user: userView(u),
      salaryBalanceKobo: salaryAcc?.balanceKobo ?? 0,
      collectionAccount: account && { status: account.status, accountNumber: account.accountNumber, bankName: account.bankName, accountName: account.accountName, failureReason: account.failureReason },
      kycChecks: kyc.map((k) => ({ id: k.id, idType: k.idType, idLast4: k.idLast4, status: k.status, reason: k.reason, provider: k.provider, createdAt: k.createdAt })),
      wallets: wallets.map((w) => ({ id: w.id, name: w.name, category: w.category, balanceKobo: bal.get(w.id) ?? 0, targetKobo: w.targetKobo })),
      beneficiaries: bens.map((b) => ({ id: b.id, name: b.name, bankName: b.bankName, accountLast4: b.accountNumber.slice(-4), category: b.category })),
      rules,
      runs,
      salaryPayments: payments,
    };
  }

  async salaryPayments(admin: User, q: { page: number; pageSize: number; search?: string; status?: string; from?: string; to?: string }) {
    let ids = await this.scopedUserIds(admin);
    if (q.search && ids.length) {
      const hits = await this.tx.manager
        .getRepository(User)
        .createQueryBuilder('u')
        .select('u.id', 'id')
        .where('u.id IN (:...ids)', { ids })
        .andWhere("(u.email ILIKE :s OR (u.first_name || ' ' || u.last_name) ILIKE :s)", { s: likeEscape(q.search) })
        .getRawMany<{ id: string }>();
      ids = hits.map((h) => h.id);
    }
    const query = this.tx.manager
      .getRepository(SalaryPayment)
      .createQueryBuilder('p')
      .where('p.user_id IN (:...ids)', { ids: ids.length ? ids : ['00000000-0000-0000-0000-000000000000'] });
    // Calendar days in the Lagos time zone, matching how users see dates.
    if (q.from) query.andWhere("p.received_at >= (:from::date)::timestamp AT TIME ZONE 'Africa/Lagos'", { from: q.from });
    if (q.to) query.andWhere("p.received_at < ((:to::date + 1)::timestamp AT TIME ZONE 'Africa/Lagos')", { to: q.to });
    if (q.status === 'NOT_SPLIT') query.andWhere('NOT EXISTS (SELECT 1 FROM split_runs r WHERE r.salary_payment_id = p.id)');
    else if (q.status) query.andWhere('EXISTS (SELECT 1 FROM split_runs r WHERE r.salary_payment_id = p.id AND r.status = :status)', { status: q.status });
    const [items, total] = await query
      .orderBy('p.received_at', 'DESC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    const users = await this.tx.manager.getRepository(User).find({ where: { id: In(items.map((i) => i.userId)) } });
    const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
    const runs = await this.tx.manager.getRepository(SplitRun).find({ where: { salaryPaymentId: In(items.map((i) => i.id)) } });
    const runByPayment = new Map(runs.map((r) => [r.salaryPaymentId, r]));
    return paginate(
      items.map((p) => ({ ...p, userName: names.get(p.userId) ?? '', run: runByPayment.get(p.id) ? { id: runByPayment.get(p.id)!.id, status: runByPayment.get(p.id)!.status } : null })),
      total,
      q.page,
      q.pageSize,
    );
  }

  async auditLogs(admin: User, q: { page: number; pageSize: number; search?: string; action?: string }) {
    const query = this.tx.manager
      .getRepository(AuditLog)
      .createQueryBuilder('a')
      .leftJoin(User, 'u', 'u.id = a.actor_id')
      .select(['a.id AS id', 'a.action AS action', 'a.entity AS entity', 'a.entity_id AS "entityId"', 'a.created_at AS "createdAt"', 'a.ip AS ip', 'u.email AS "actorEmail"']);
    if (q.action) query.andWhere('a.action = :action', { action: q.action });
    if (q.search) query.andWhere('(a.action ILIKE :s OR u.email ILIKE :s)', { s: likeEscape(q.search) });
    const total = await query.getCount();
    const rows = await query
      .orderBy('a.created_at', 'DESC')
      .offset((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .getRawMany();
    return paginate(rows, total, q.page, q.pageSize);
  }

  async runs(admin: User, q: { page: number; pageSize: number; status?: string }) {
    const ids = await this.scopedUserIds(admin);
    const where = { userId: In(ids), ...(q.status ? { status: q.status as SplitRun['status'] } : {}) };
    const [items, total] = await this.tx.manager.getRepository(SplitRun).findAndCount({ where, order: { createdAt: 'DESC' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const users = await this.tx.manager.getRepository(User).find({ where: { id: In(items.map((i) => i.userId)) } });
    const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
    return paginate(items.map((r) => ({ ...r, userName: names.get(r.userId) ?? '' })), total, q.page, q.pageSize);
  }

  async transfers(admin: User, q: { page: number; pageSize: number; status?: string }) {
    const ids = await this.scopedUserIds(admin);
    const where = { userId: In(ids), ...(q.status ? { status: q.status as Transfer['status'] } : {}) };
    const [items, total] = await this.tx.manager.getRepository(Transfer).findAndCount({ where, order: { createdAt: 'DESC' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    return paginate(items, total, q.page, q.pageSize);
  }

  /**
   * FR-31: a test salary pay-in that goes through the same provider-event pipeline as a real webhook,
   * clearly labelled as ADMIN_TEST. Refused outside test/staging so it can never mint money in production.
   */
  async testPayIn(admin: User, input: { userId: string; amountKobo: number; narration?: string }, appEnv: string, ip: string | null, liveKeys = false) {
    if (appEnv === 'production') throw new AppError('NOT_ALLOWED', 'Test pay-ins are disabled in production.', 403);
    // Minted test salary could otherwise be paid out as real money through a live payment key.
    if (liveKeys) throw new AppError('NOT_ALLOWED', 'Test pay-ins are disabled while live payment keys are configured.', 403);
    await this.assertInScope(admin, input.userId);
    const account = await this.tx.manager.getRepository(CollectionAccount).findOneBy({ userId: input.userId });
    if (!account || account.status !== 'ACTIVE' || !account.providerCustomerCode)
      throw new AppError('NO_COLLECTION_ACCOUNT', 'This user does not have an active salary account yet.', 409);
    const eventKey = `admin-test:${randomUUID()}`;
    const eventId = await this.events.store('admin-test', eventKey, 'collection.received', {
      type: 'collection.received',
      eventKey,
      customerRef: account.providerCustomerCode,
      amountKobo: input.amountKobo,
      senderName: input.narration?.trim() || 'Test employer (admin pay-in)',
      occurredAt: new Date().toISOString(),
    });
    await this.audit.log({ actorId: admin.id, userId: input.userId, action: 'admin.test_pay_in', meta: { amountKobo: input.amountKobo, eventId }, ip });
    return { eventId };
  }

  async decideKyc(admin: User, userId: string, decision: 'APPROVED' | 'REJECTED' | 'ACTION_REQUIRED', reason: string, ip: string | null) {
    await this.assertInScope(admin, userId);
    await this.kyc.decide(userId, decision, reason, admin.id);
    await this.audit.log({ actorId: admin.id, userId, action: 'admin.kyc_decision', meta: { decision }, ip });
    return { ok: true };
  }

  async setDisabled(admin: User, userId: string, disabled: boolean, ip: string | null) {
    await this.assertInScope(admin, userId);
    await this.tx.run(async (m) => {
      await m.getRepository(User).update({ id: userId }, { disabledAt: disabled ? new Date() : null });
      if (disabled) await m.getRepository(Session).update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.audit.log({ actorId: admin.id, userId, action: disabled ? 'admin.user_disabled' : 'admin.user_enabled', ip }, m);
    });
    return { ok: true };
  }
}
