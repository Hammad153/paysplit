import { Injectable } from '@nestjs/common';
import type { Metric, MetricWindow, MetricsReport } from '@paysplit/contracts';
import { TxService } from '../../core/tx.service';

/** A transfer still waiting on the bank after this long is counted as not yet reconciled. */
const RECONCILE_GRACE = '1 hour';

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

function rate(m: Omit<Metric, 'kind' | 'value'>): Metric {
  return { ...m, kind: 'rate', value: pct(m.numerator, m.denominator) };
}

/**
 * PRD 4.2 success metrics, computed from the records themselves (no separate analytics store), so every
 * number can be traced back to rows. Demo accounts are left out. The window limits which sign-ups,
 * runs, transfers and messages are counted; "all" counts everything.
 */
@Injectable()
export class MetricsService {
  constructor(private readonly tx: TxService) {}

  async report(window: MetricWindow, now = new Date()): Promise<MetricsReport> {
    const since = window === 'all' ? null : new Date(now.getTime() - Number(window) * 86_400_000);
    // Retention needs a look-back; "all" uses the last 30 days of sign-ins.
    const activeSince = since ?? new Date(now.getTime() - 30 * 86_400_000);
    const [r] = await this.tx.manager.query(
      `WITH c AS (
         SELECT * FROM users WHERE role = 'USER' AND NOT is_demo AND ($1::timestamptz IS NULL OR created_at >= $1)
       ), live AS (SELECT id FROM users WHERE role = 'USER' AND NOT is_demo)
       SELECT
         (SELECT count(*) FROM c)::int AS signed_up,
         (SELECT count(*) FROM c WHERE country IS NOT NULL AND phone_number IS NOT NULL)::int AS profile_done,
         (SELECT count(*) FROM c WHERE email_verified_at IS NOT NULL)::int AS verified_email,
         (SELECT count(*) FROM c WHERE kyc_status = 'APPROVED')::int AS kyc_approved,
         (SELECT count(*) FROM c WHERE kyc_status = 'APPROVED' AND EXISTS (SELECT 1 FROM collection_accounts a WHERE a.user_id = c.id AND a.status = 'ACTIVE'))::int AS provisioned,
         (SELECT count(*) FROM c WHERE EXISTS (SELECT 1 FROM wallets w WHERE w.user_id = c.id))::int AS with_wallet,
         (SELECT count(*) FROM c WHERE EXISTS (SELECT 1 FROM beneficiaries b WHERE b.user_id = c.id))::int AS with_beneficiary,
         (SELECT count(*) FROM c WHERE EXISTS (
            SELECT 1 FROM split_rules r WHERE r.user_id = c.id AND (r.status = 'ACTIVE' OR EXISTS (SELECT 1 FROM split_run_items i WHERE i.rule_id = r.id))
         ))::int AS with_active_rule,
         (SELECT count(*) FROM split_runs s WHERE s.user_id IN (SELECT id FROM live) AND s.status <> 'PENDING' AND ($1::timestamptz IS NULL OR s.created_at >= $1))::int AS runs_finished,
         (SELECT count(*) FROM split_runs s WHERE s.user_id IN (SELECT id FROM live) AND s.status = 'SUCCESSFUL' AND ($1::timestamptz IS NULL OR s.created_at >= $1))::int AS runs_ok,
         (SELECT count(*) FROM (SELECT salary_payment_id FROM split_runs GROUP BY salary_payment_id HAVING count(*) > 1) d)::int AS dup_runs,
         (SELECT count(*) FROM (SELECT run_item_id FROM transfers WHERE run_item_id IS NOT NULL GROUP BY run_item_id HAVING count(*) > 1) d)::int AS dup_transfers,
         (SELECT count(*) FROM transfers t WHERE t.user_id IN (SELECT id FROM live) AND ($1::timestamptz IS NULL OR t.created_at >= $1) AND t.created_at < now() - interval '${RECONCILE_GRACE}')::int AS transfers_due,
         (SELECT count(*) FROM transfers t WHERE t.user_id IN (SELECT id FROM live) AND ($1::timestamptz IS NULL OR t.created_at >= $1) AND t.created_at < now() - interval '${RECONCILE_GRACE}' AND t.status IN ('SUCCESS','FAILED','REVERSED'))::int AS transfers_reconciled,
         (SELECT count(*) FROM transfers t WHERE t.user_id IN (SELECT id FROM live) AND ($1::timestamptz IS NULL OR t.created_at >= $1) AND t.status IN ('SUCCESS','FAILED','REVERSED'))::int AS transfers_settled,
         (SELECT count(*) FROM transfers t WHERE t.user_id IN (SELECT id FROM live) AND ($1::timestamptz IS NULL OR t.created_at >= $1) AND t.status IN ('FAILED','REVERSED'))::int AS transfers_failed,
         (SELECT count(*) FROM ledger_transactions l WHERE l.user_id IN (SELECT id FROM live) AND l.status = 'SUCCESS' AND ($1::timestamptz IS NULL OR l.created_at >= $1))::int AS ltx_done,
         (SELECT count(*) FROM ledger_transactions l WHERE l.user_id IN (SELECT id FROM live) AND l.status = 'SUCCESS' AND ($1::timestamptz IS NULL OR l.created_at >= $1)
            AND (SELECT count(*) FROM ledger_entries e WHERE e.transaction_id = l.id) >= 2
            AND (SELECT sum(e.amount_kobo) FROM ledger_entries e WHERE e.transaction_id = l.id) = 0)::int AS ltx_with_receipt,
         (SELECT count(*) FROM users u WHERE u.id IN (SELECT id FROM live) AND u.created_at < $2)::int AS retained_base,
         (SELECT count(*) FROM users u WHERE u.id IN (SELECT id FROM live) AND u.created_at < $2 AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.created_at >= $2))::int AS retained,
         (SELECT count(*) FROM live)::int AS live_users,
         (SELECT count(DISTINCT q.user_id) FROM support_requests q WHERE q.user_id IN (SELECT id FROM live) AND ($1::timestamptz IS NULL OR q.created_at >= $1))::int AS contacted,
         (SELECT COALESCE(json_object_agg(category, n), '{}'::json) FROM (
            SELECT q.category, count(*)::int AS n FROM support_requests q WHERE q.user_id IN (SELECT id FROM live) AND ($1::timestamptz IS NULL OR q.created_at >= $1) GROUP BY q.category
         ) g) AS support_by_category`,
      [since, activeSince],
    );
    const dup = r.dup_runs + r.dup_transfers;
    const metrics: Metric[] = [
      rate({ key: 'signup_completion', name: 'Signup completion rate', owner: 'Product', goodWhen: 'higher', numerator: r.profile_done, denominator: r.signed_up,
        definition: 'New accounts that finished sign-up (country and phone number saved) out of all new accounts.' }),
      rate({ key: 'email_verification', name: 'Email verification rate', owner: 'Product', goodWhen: 'higher', numerator: r.verified_email, denominator: r.signed_up,
        definition: 'New accounts that confirmed their email out of all new accounts.' }),
      rate({ key: 'kyc_completion', name: 'KYC completion rate', owner: 'Compliance', goodWhen: 'higher', numerator: r.kyc_approved, denominator: r.verified_email,
        definition: 'Accounts with identity approved out of new accounts with a confirmed email.' }),
      rate({ key: 'account_provisioning', name: 'Virtual account provisioning rate', owner: 'Payments', goodWhen: 'higher', numerator: r.provisioned, denominator: r.kyc_approved,
        definition: 'Verified accounts with an active salary account out of all verified new accounts.' }),
      rate({ key: 'wallet_creation', name: 'Wallet creation rate', owner: 'Product', goodWhen: 'higher', numerator: r.with_wallet, denominator: r.signed_up,
        definition: 'New accounts that created at least one wallet.' }),
      rate({ key: 'beneficiary_setup', name: 'Beneficiary setup rate', owner: 'Product', goodWhen: 'higher', numerator: r.with_beneficiary, denominator: r.signed_up,
        definition: 'New accounts that added at least one beneficiary.' }),
      rate({ key: 'rule_activation', name: 'Split-rule activation rate', owner: 'Product', goodWhen: 'higher', numerator: r.with_active_rule, denominator: r.signed_up,
        definition: 'New accounts with at least one rule that is active or has been used in a split.' }),
      rate({ key: 'split_success', name: 'Successful split execution rate', owner: 'Engineering', goodWhen: 'higher', numerator: r.runs_ok, denominator: r.runs_finished,
        definition: 'Finished split runs that completed in full, out of all finished runs in the window.' }),
      { key: 'duplicate_execution', name: 'Duplicate execution count', owner: 'Engineering', goodWhen: 'lower', kind: 'count', numerator: dup, denominator: 0, value: dup,
        breakdown: { splitRuns: r.dup_runs, transfers: r.dup_transfers },
        definition: 'Salary payments split more than once, plus split items paid out more than once. Target: zero.' },
      rate({ key: 'reconciliation', name: 'Transaction reconciliation rate', owner: 'Finance', goodWhen: 'higher', numerator: r.transfers_reconciled, denominator: r.transfers_due,
        definition: `Bank transfers older than ${RECONCILE_GRACE} whose final outcome is confirmed by the provider.` }),
      rate({ key: 'transfer_failure', name: 'Transfer failure rate', owner: 'Payments', goodWhen: 'lower', numerator: r.transfers_failed, denominator: r.transfers_settled,
        definition: 'Bank transfers that failed or were reversed, out of transfers with a final outcome.' }),
      rate({ key: 'receipt_availability', name: 'Receipt and statement availability', owner: 'Engineering', goodWhen: 'higher', numerator: r.ltx_with_receipt, denominator: r.ltx_done,
        definition: 'Completed transactions with balanced ledger entries, which is what each receipt and statement line is built from.' }),
      rate({ key: 'active_retention', name: 'Active user retention', owner: 'Product', goodWhen: 'higher', numerator: r.retained, denominator: r.retained_base,
        definition: since
          ? 'Accounts created before the window that signed in during it.'
          : 'Accounts created more than 30 days ago that signed in during the last 30 days.' }),
      rate({ key: 'support_contact', name: 'Support contact rate', owner: 'Support', goodWhen: 'lower', numerator: r.contacted, denominator: r.live_users,
        breakdown: r.support_by_category as Record<string, number>,
        definition: 'Accounts that contacted support in the window, out of all accounts; split by topic.' }),
    ];
    return { window, since: since?.toISOString() ?? null, generatedAt: now.toISOString(), metrics };
  }
}
