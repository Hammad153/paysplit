import { Injectable } from '@nestjs/common';
import { TxService } from '../../core/tx.service';

const MAX_RECONCILIATION_ROWS = 50;

function coerceNumericFields<T extends Record<string, unknown>>(rows: T[], numericKeys: ReadonlyArray<string>): T[] {
  const keySet = new Set(numericKeys);
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, keySet.has(key) ? Number(value) : value])) as T,
  );
}

/**
 * Read-only reconciliation report surfacing held/stuck transfers, failed payouts,
 * webhook ingestion errors, and double-entry ledger invariants.
 */
@Injectable()
export class ReconciliationService {
  constructor(private readonly txService: TxService) {}

  async report() {
    const manager = this.txService.manager;
    const transferColumns = [
      'trf.id',
      'trf.reference',
      'trf.status',
      'trf.amount_kobo::bigint AS "amountKobo"',
      'trf.attempts',
      'trf.failure_reason AS "failureReason"',
      'trf.created_at AS "createdAt"',
      'trf.updated_at AS "updatedAt"',
      'trf.user_id AS "userId"',
      'usr.email AS "userEmail"',
    ].join(', ');

    const [heldRows, stuckRows, failedRows, eventErrors, unbalancedRows, balanceMismatches] = await Promise.all([
      manager.query(
        `SELECT ${transferColumns}
         FROM transfers trf JOIN users usr ON usr.id = trf.user_id
         WHERE trf.status = 'UNCONFIRMED'
         ORDER BY trf.created_at
         LIMIT ${MAX_RECONCILIATION_ROWS}`,
      ),
      manager.query(
        `SELECT ${transferColumns}
         FROM transfers trf JOIN users usr ON usr.id = trf.user_id
         WHERE trf.status IN ('PENDING', 'PROCESSING') AND trf.created_at < now() - interval '1 hour'
         ORDER BY trf.created_at
         LIMIT ${MAX_RECONCILIATION_ROWS}`,
      ),
      manager.query(
        `SELECT ${transferColumns}
         FROM transfers trf JOIN users usr ON usr.id = trf.user_id
         WHERE trf.status IN ('FAILED', 'REVERSED') AND trf.updated_at >= now() - interval '7 days'
         ORDER BY trf.updated_at DESC
         LIMIT ${MAX_RECONCILIATION_ROWS}`,
      ),
      manager.query(
        `SELECT id, provider, type, event_key AS "eventKey", error, created_at AS "createdAt"
         FROM provider_events
         WHERE error IS NOT NULL
         ORDER BY created_at DESC
         LIMIT ${MAX_RECONCILIATION_ROWS}`,
      ),
      manager.query(
        `SELECT ltx.id, ltx.reference, ltx.kind, sum(entry.amount_kobo)::bigint AS "offByKobo", ltx.created_at AS "createdAt"
         FROM ledger_transactions ltx
         JOIN ledger_entries entry ON entry.transaction_id = ltx.id
         GROUP BY ltx.id
         HAVING sum(entry.amount_kobo) <> 0
         ORDER BY ltx.created_at DESC
         LIMIT ${MAX_RECONCILIATION_ROWS}`,
      ),
      manager.query(
        `SELECT acc.id, acc.code, acc.balance_kobo::bigint AS "cachedKobo", COALESCE(sum(entry.amount_kobo), 0)::bigint AS "entriesKobo"
         FROM ledger_accounts acc
         LEFT JOIN ledger_entries entry ON entry.account_id = acc.id
         GROUP BY acc.id
         HAVING acc.balance_kobo <> COALESCE(sum(entry.amount_kobo), 0)
         LIMIT ${MAX_RECONCILIATION_ROWS}`,
      ),
    ]);

    const sections = {
      heldTransfers: coerceNumericFields(heldRows, ['amountKobo']),
      stuckTransfers: coerceNumericFields(stuckRows, ['amountKobo']),
      failedTransfers: coerceNumericFields(failedRows, ['amountKobo']),
      eventErrors,
      unbalancedTransactions: coerceNumericFields(unbalancedRows, ['offByKobo']),
      balanceMismatches: coerceNumericFields(balanceMismatches, ['cachedKobo', 'entriesKobo']),
    };

    const blockingIssueCount =
      sections.heldTransfers.length +
      sections.stuckTransfers.length +
      sections.eventErrors.length +
      sections.unbalancedTransactions.length +
      sections.balanceMismatches.length;

    return {
      checkedAt: new Date().toISOString(),
      clean: blockingIssueCount === 0,
      ...sections,
    };
  }
}
