import { percentOf, type DestinationType, type RuleMethod } from '@paysplit/contracts';

export interface AllocRule {
  id: string;
  name: string;
  method: RuleMethod;
  value: number;
  priority: number;
  createdAt: Date;
  destinationType: DestinationType;
  destinationId: string;
}

export interface Allocation {
  rule: AllocRule;
  amountKobo: number;
  status: 'ALLOCATE' | 'SKIPPED_INSUFFICIENT_FUNDS';
}

/** Sorts rules deterministically: lower priority number first, then earlier creation, then ID. */
export function orderRules<T extends Pick<AllocRule, 'priority' | 'createdAt' | 'id'>>(rules: T[]): T[] {
  return [...rules].sort(
    (left, right) =>
      left.priority - right.priority ||
      left.createdAt.getTime() - right.createdAt.getTime() ||
      left.id.localeCompare(right.id),
  );
}

/**
 * Computes deterministic split allocations in priority order.
 * Percentage rules always evaluate against `salaryKobo` (rounded down), while
 * any rule exceeding the remaining balance is skipped whole without partial payouts.
 */
export function allocate(
  salaryKobo: number,
  availableKobo: number,
  rules: AllocRule[],
): { allocations: Allocation[]; remainingKobo: number } {
  let remainingKobo = Math.min(salaryKobo, availableKobo);
  const allocations: Allocation[] = [];

  for (const rule of orderRules(rules)) {
    const requestedKobo = rule.method === 'FIXED' ? rule.value : percentOf(salaryKobo, rule.value);
    if (requestedKobo <= 0) {
      continue;
    }

    if (requestedKobo > remainingKobo) {
      allocations.push({ rule, amountKobo: requestedKobo, status: 'SKIPPED_INSUFFICIENT_FUNDS' });
      continue;
    }

    remainingKobo -= requestedKobo;
    allocations.push({ rule, amountKobo: requestedKobo, status: 'ALLOCATE' });
  }

  return { allocations, remainingKobo };
}
