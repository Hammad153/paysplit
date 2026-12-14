import { paginate } from '../../common/pagination';
import { Injectable } from '@nestjs/common';
import type { RuleInput } from '@paysplit/contracts';
import { EntityManager, IsNull, Not } from 'typeorm';
import { AppError, conflict, notFound } from '../../common/errors';
import { AuditService } from '../../core/audit.service';
import { TxService } from '../../core/tx.service';
import { Beneficiary, SplitRule, User, Wallet } from '../../entities';
import { assertKycApproved } from '../onboarding/kyc-gate';
import { orderRules } from './allocate';

const MAX_PERCENT_BPS = 10_000;

@Injectable()
export class RulesService {
  constructor(
    private readonly txService: TxService,
    private readonly auditService: AuditService,
  ) {}

  async executions(userId: string, ruleId: string, page: number, pageSize: number) {
    const [rows, total]: [Array<Record<string, unknown>>, number] = await Promise.all([
      this.txService.manager.query(
        `SELECT i.id, i.run_id, i.amount_kobo, i.status, i.reason, i.destination_name, i.rule_snapshot, i.created_at,
                p.amount_kobo AS salary_kobo, p.received_at
           FROM split_run_items i
           JOIN split_runs r ON r.id = i.run_id
           JOIN salary_payments p ON p.id = r.salary_payment_id
          WHERE i.rule_id = $1 AND r.user_id = $2
          ORDER BY i.created_at DESC LIMIT $3 OFFSET $4`,
        [ruleId, userId, pageSize, (page - 1) * pageSize],
      ),
      this.txService.manager
        .query(`SELECT count(*)::int AS n FROM split_run_items i JOIN split_runs r ON r.id = i.run_id WHERE i.rule_id = $1 AND r.user_id = $2`, [ruleId, userId])
        .then((r: Array<{ n: number }>) => r[0]!.n),
    ]);
    return paginate(
      rows.map((r) => ({
        id: r.id,
        runId: r.run_id,
        status: r.status,
        reason: r.reason,
        destinationName: r.destination_name,
        amountKobo: Number(r.amount_kobo),
        requestedKobo: Number((r.rule_snapshot as { requestedKobo?: number })?.requestedKobo ?? r.amount_kobo),
        salaryKobo: Number(r.salary_kobo),
        receivedAt: r.received_at,
        createdAt: r.created_at,
      })),
      total,
      page,
      pageSize,
    );
  }

  async list(userId: string) {
    const rules = await this.txService.manager
      .getRepository(SplitRule)
      .find({ where: { userId, deletedAt: IsNull() } });

    const [nameMap, monthlyTotals] = await Promise.all([
      this.destinationNames(this.txService.manager, userId),
      this.computeMonthlyAllocations(userId),
    ]);

    return orderRules(rules).map((rule) => ({
      ...rule,
      destinationName: nameMap.get(rule.destinationId) ?? 'Removed destination',
      allocatedThisMonthKobo: monthlyTotals.get(rule.id) ?? 0,
    }));
  }

  private async computeMonthlyAllocations(userId: string): Promise<Map<string, number>> {
    const rows: Array<{ rule_id: string; total: string }> = await this.txService.manager.query(
      `SELECT item.rule_id, SUM(item.amount_kobo)::text AS total
       FROM split_run_items item
       JOIN split_runs run ON run.id = item.run_id
       WHERE run.user_id = $1
         AND item.status = 'SUCCESS'
         AND item.created_at >= date_trunc('month', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos'
       GROUP BY item.rule_id`,
      [userId],
    );
    return new Map(rows.map((row) => [row.rule_id, Number(row.total)]));
  }

  async destinationNames(manager: EntityManager, userId: string): Promise<Map<string, string>> {
    const [wallets, beneficiaries] = await Promise.all([
      manager.getRepository(Wallet).find({ where: { userId }, select: ['id', 'name'] }),
      manager.getRepository(Beneficiary).find({ where: { userId }, select: ['id', 'name', 'bankName'] }),
    ]);

    return new Map<string, string>([
      ...wallets.map((wallet) => [wallet.id, `${wallet.name} (wallet)`] as const),
      ...beneficiaries.map((beneficiary) => [beneficiary.id, `${beneficiary.name} (${beneficiary.bankName})`] as const),
    ]);
  }

  private async verifyDestinationExists(
    manager: EntityManager,
    userId: string,
    input: Pick<RuleInput, 'destinationType' | 'destinationId'>,
  ): Promise<void> {
    const exists =
      input.destinationType === 'WALLET'
        ? await manager.getRepository(Wallet).exists({ where: { id: input.destinationId, userId, archivedAt: IsNull() } })
        : await manager
            .getRepository(Beneficiary)
            .exists({ where: { id: input.destinationId, userId, archivedAt: IsNull() } });

    if (!exists) {
      throw new AppError('UNKNOWN_DESTINATION', 'Pick one of your wallets or beneficiaries.', 422, {
        destinationId: 'Pick a destination',
      });
    }
  }

  private async ensureSingleRulePerDestination(
    manager: EntityManager,
    userId: string,
    destinationId: string,
    excludeRuleId?: string,
  ): Promise<void> {
    const duplicate = await manager.getRepository(SplitRule).exists({
      where: {
        userId,
        destinationId,
        deletedAt: IsNull(),
        ...(excludeRuleId ? { id: Not(excludeRuleId) } : {}),
      },
    });

    if (duplicate) {
      throw new AppError('DUPLICATE_DESTINATION', 'This destination already has a rule. Edit that rule instead.', 409, {
        destinationId: 'Already has a rule',
      });
    }
  }

  private async ensurePercentBudget(
    manager: EntityManager,
    userId: string,
    candidate: { id?: string; method: string; value: number },
  ): Promise<void> {
    if (candidate.method !== 'PERCENT') {
      return;
    }

    const activePercentRules = await manager.getRepository(SplitRule).find({
      where: { userId, status: 'ACTIVE', method: 'PERCENT', deletedAt: IsNull() },
    });

    const otherPercentSum = activePercentRules
      .filter((rule) => rule.id !== candidate.id)
      .reduce((acc, rule) => acc + rule.value, 0);
    const totalBps = otherPercentSum + candidate.value;

    if (totalBps > MAX_PERCENT_BPS) {
      throw new AppError(
        'OVER_ALLOCATED',
        `Active percentage rules would total ${(totalBps / 100).toFixed(2)}% of your salary. Keep it at 100% or less.`,
        422,
        { value: 'Over 100% of salary' },
      );
    }
  }

  private lockUser(manager: EntityManager, userId: string) {
    return manager
      .getRepository(User)
      .createQueryBuilder('usr')
      .setLock('pessimistic_write')
      .where('usr.id = :id', { id: userId })
      .getOne();
  }

  async create(user: User, input: RuleInput) {
    return this.txService.run(async (manager) => {
      await this.lockUser(manager, user.id);
      await this.verifyDestinationExists(manager, user.id, input);
      await this.ensureSingleRulePerDestination(manager, user.id, input.destinationId);

      const ruleRepo = manager.getRepository(SplitRule);
      const createdRule = await ruleRepo.save(ruleRepo.create({ ...input, userId: user.id, status: 'DRAFT' }));
      await this.auditService.log(
        { actorId: user.id, userId: user.id, action: 'rule.created', entity: 'rule', entityId: createdRule.id },
        manager,
      );
      return createdRule;
    });
  }

  async update(user: User, ruleId: string, input: RuleInput) {
    return this.txService.run(async (manager) => {
      await this.lockUser(manager, user.id);
      const ruleRepo = manager.getRepository(SplitRule);
      const existing = await ruleRepo.findOne({ where: { id: ruleId, userId: user.id, deletedAt: IsNull() } });
      if (!existing) {
        throw notFound('Rule');
      }

      await this.verifyDestinationExists(manager, user.id, input);
      await this.ensureSingleRulePerDestination(manager, user.id, input.destinationId, ruleId);
      if (existing.status === 'ACTIVE') {
        await this.ensurePercentBudget(manager, user.id, { id: ruleId, method: input.method, value: input.value });
      }

      await ruleRepo.update({ id: ruleId }, input);
      await this.auditService.log(
        {
          actorId: user.id,
          userId: user.id,
          action: 'rule.updated',
          entity: 'rule',
          entityId: ruleId,
          meta: { before: { method: existing.method, value: existing.value, priority: existing.priority } },
        },
        manager,
      );
      return ruleRepo.findOneByOrFail({ id: ruleId });
    });
  }

  async setStatus(user: User, ruleId: string, nextStatus: 'ACTIVE' | 'PAUSED') {
    if (nextStatus === 'ACTIVE') {
      assertKycApproved(user);
    }

    return this.txService.run(async (manager) => {
      await this.lockUser(manager, user.id);
      const ruleRepo = manager.getRepository(SplitRule);
      const existing = await ruleRepo.findOne({ where: { id: ruleId, userId: user.id, deletedAt: IsNull() } });
      if (!existing) {
        throw notFound('Rule');
      }
      if (existing.status === nextStatus) {
        return existing;
      }

      if (nextStatus === 'ACTIVE') {
        await this.verifyDestinationExists(manager, user.id, existing);
        await this.ensurePercentBudget(manager, user.id, existing);
      }

      await ruleRepo.update({ id: ruleId }, { status: nextStatus });
      await this.auditService.log(
        {
          actorId: user.id,
          userId: user.id,
          action: nextStatus === 'ACTIVE' ? 'rule.activated' : 'rule.paused',
          entity: 'rule',
          entityId: ruleId,
        },
        manager,
      );

      return { ...existing, status: nextStatus };
    });
  }

  async remove(user: User, ruleId: string): Promise<void> {
    await this.txService.run(async (manager) => {
      const ruleRepo = manager.getRepository(SplitRule);
      const existing = await ruleRepo.findOne({ where: { id: ruleId, userId: user.id, deletedAt: IsNull() } });
      if (!existing) {
        throw notFound('Rule');
      }
      if (existing.status === 'ACTIVE') {
        throw conflict('RULE_ACTIVE', 'Pause this rule before deleting it.');
      }

      await ruleRepo.update({ id: ruleId }, { deletedAt: new Date() });
      await this.auditService.log(
        { actorId: user.id, userId: user.id, action: 'rule.deleted', entity: 'rule', entityId: ruleId },
        manager,
      );
    });
  }
}
