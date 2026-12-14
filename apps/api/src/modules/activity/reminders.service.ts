import { Injectable, OnModuleInit } from '@nestjs/common';
import { formatDate, formatNaira, nextSalaryDate } from '@paysplit/contracts';
import { IsNull, Not } from 'typeorm';
import { JOB, JobsService } from '../../core/jobs.service';
import { NotificationsService } from '../../core/notifications.service';
import { TxService } from '../../core/tx.service';
import { SplitRule, User } from '../../entities';

const DAY_IN_MS = 86_400_000;
const REMINDER_LEAD_DAYS = 3;

interface MonthlySummaryRow {
  user_id: string;
  salary: string;
  wallets: string;
  transfers: string;
}

@Injectable()
export class RemindersService implements OnModuleInit {
  constructor(
    private readonly txService: TxService,
    private readonly jobsService: JobsService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.jobsService.register(JOB.upcomingSalaryReminders, () => this.upcoming());
    this.jobsService.register(JOB.monthlySummary, () => this.monthly());
  }

  async upcoming(referenceDate = new Date()): Promise<void> {
    const eligibleUsers = await this.txService.manager.getRepository(User).find({
      where: { expectedSalaryDay: Not(IsNull()), kycStatus: 'APPROVED' },
    });

    const todayUtcMs = Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate(),
    );

    for (const user of eligibleUsers) {
      const nextDate = nextSalaryDate(user.expectedSalaryDay!, referenceDate);
      const daysUntilSalary = Math.round((nextDate.getTime() - todayUtcMs) / DAY_IN_MS);
      if (daysUntilSalary !== REMINDER_LEAD_DAYS) {
        continue;
      }

      const activeRuleCount = await this.txService.manager.getRepository(SplitRule).count({
        where: { userId: user.id, status: 'ACTIVE', deletedAt: IsNull() },
      });

      const body =
        activeRuleCount > 0
          ? `Payday is estimated for ${formatDate(nextDate)}. ${activeRuleCount} active rule${activeRuleCount > 1 ? 's' : ''} will run automatically once funds land.`
          : `Payday is estimated for ${formatDate(nextDate)}. Add or activate a split rule if you want incoming funds routed automatically.`;

      await this.txService.run((manager, afterCommit) =>
        this.notifications.notify(manager, afterCommit, {
          userId: user.id,
          kind: 'UPCOMING_SPLIT',
          title: 'Payday approaching in 3 days',
          body,
          link: '/rules',
          dedupeKey: `upcoming:${user.id}:${nextDate.toISOString().slice(0, 7)}`,
        }),
      );
    }
  }

  async monthly(referenceDate = new Date()): Promise<void> {
    const previousMonthStart = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() - 1, 1));
    const monthLabel = previousMonthStart.toLocaleString('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

    const summaryRows: MonthlySummaryRow[] = await this.txService.manager.query(
      `SELECT ltx.user_id,
              COALESCE(SUM(amount_kobo) FILTER (WHERE kind = 'PAY_IN'), 0) AS salary,
              COALESCE(SUM(amount_kobo) FILTER (WHERE kind = 'SPLIT_TO_WALLET'), 0) AS wallets,
              COALESCE(SUM(amount_kobo) FILTER (WHERE kind = 'SPLIT_TO_BENEFICIARY' AND status = 'SUCCESS'), 0) AS transfers
       FROM ledger_transactions ltx
       JOIN users usr ON usr.id = ltx.user_id
       WHERE ltx.created_at >= $1 AND ltx.created_at < ($1::timestamptz + interval '1 month')
       GROUP BY ltx.user_id`,
      [previousMonthStart.toISOString()],
    );

    const monthKey = previousMonthStart.toISOString().slice(0, 7);
    for (const row of summaryRows) {
      await this.txService.run((manager, afterCommit) =>
        this.notifications.notify(manager, afterCommit, {
          userId: row.user_id,
          kind: 'MONTHLY_SUMMARY',
          title: `Your ${monthLabel} summary`,
          body: `Salary in: ${formatNaira(Number(row.salary))}. Saved to wallets: ${formatNaira(Number(row.wallets))}. Sent to beneficiaries: ${formatNaira(Number(row.transfers))}.`,
          link: '/transactions',
          dedupeKey: `monthly:${row.user_id}:${monthKey}`,
        }),
      );
    }
  }
}
