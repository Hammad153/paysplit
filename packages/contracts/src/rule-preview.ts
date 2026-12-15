import type { RuleMethod } from './enums';
import { percentOf } from './money';

const FULL_SALARY_BPS = 10_000;

export interface PreviewRule {
  id: string;
  method: RuleMethod;
  value: number;
  priority: number;
  createdAt: string;
}

export interface PreviewDraft {
  /** Set when editing an existing rule: it is excluded from the "other rules" and keeps its creation time. */
  id?: string;
  method: RuleMethod;
  value: number;
  priority: number;
  createdAt?: string;
}

export type RulePreviewStatus = 'OK' | 'EXCEEDS_REMAINING' | 'OVER_100_PERCENT' | 'NO_BASELINE' | 'INCOMPLETE';

export interface RulePreview {
  status: RulePreviewStatus;
  /** What the draft rule would move from `baseKobo`. */
  amountKobo: number;
  /** Money left for the draft after every rule that runs before it. */
  remainingBeforeKobo: number;
  remainingAfterKobo: number;
  /** How much the draft is short by when status is EXCEEDS_REMAINING. */
  shortfallKobo: number;
  /** Active percentage rules including the draft, in basis points. */
  totalPercentBps: number;
}

const amountFor = (baseKobo: number, rule: Pick<PreviewRule, 'method' | 'value'>) =>
  rule.method === 'FIXED' ? rule.value : percentOf(baseKobo, rule.value);

/**
 * Mirrors the server's allocation order (lower priority number first, then earlier creation) so the rule
 * form can show, before saving, what a rule would do to a salary of `baseKobo`. `otherRules` must be the
 * user's active rules. A rule that does not fit is skipped whole and spends nothing, as on the server.
 */
export function previewRule(baseKobo: number, otherRules: PreviewRule[], draft: PreviewDraft): RulePreview {
  const others = otherRules.filter((r) => r.id !== draft.id);
  const totalPercentBps =
    others.filter((r) => r.method === 'PERCENT').reduce((sum, r) => sum + r.value, 0) +
    (draft.method === 'PERCENT' && Number.isFinite(draft.value) ? draft.value : 0);
  const empty = {
    amountKobo: 0,
    remainingBeforeKobo: Math.max(0, baseKobo),
    remainingAfterKobo: Math.max(0, baseKobo),
    shortfallKobo: 0,
    totalPercentBps,
  };

  if (!Number.isFinite(draft.value) || draft.value <= 0) return { status: 'INCOMPLETE', ...empty };
  if (baseKobo <= 0) return { status: 'NO_BASELINE', ...empty };

  const draftCreated = draft.createdAt ? new Date(draft.createdAt).getTime() : Number.POSITIVE_INFINITY;
  const before = others
    .filter((r) => r.priority < draft.priority || (r.priority === draft.priority && new Date(r.createdAt).getTime() <= draftCreated))
    .sort((a, b) => a.priority - b.priority || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  let remaining = baseKobo;
  for (const rule of before) {
    const amount = amountFor(baseKobo, rule);
    if (amount > 0 && amount <= remaining) remaining -= amount;
  }

  const amountKobo = amountFor(baseKobo, draft);
  const result = { amountKobo, remainingBeforeKobo: remaining, totalPercentBps };
  if (totalPercentBps > FULL_SALARY_BPS) return { status: 'OVER_100_PERCENT', ...result, remainingAfterKobo: remaining, shortfallKobo: 0 };
  if (amountKobo > remaining)
    return { status: 'EXCEEDS_REMAINING', ...result, remainingAfterKobo: remaining, shortfallKobo: amountKobo - remaining };
  return { status: 'OK', ...result, remainingAfterKobo: remaining - amountKobo, shortfallKobo: 0 };
}

export interface PlanLine {
  id: string;
  priority: number;
  requestedKobo: number;
  allocatedKobo: number;
  status: 'ALLOCATE' | 'SKIPPED_INSUFFICIENT_FUNDS';
  remainingAfterKobo: number;
}

export interface PlanPreview {
  lines: PlanLine[];
  totalAllocatedKobo: number;
  remainingKobo: number;
  totalPercentBps: number;
  overAllocatedPercent: boolean;
}

/**
 * The whole active plan against a salary, in the same order and with the same rounding and skip rules
 * as the server's allocate(): a rule that does not fit is skipped whole and spends nothing.
 */
export function previewPlan(baseKobo: number, rules: PreviewRule[]): PlanPreview {
  const ordered = [...rules].sort(
    (a, b) => a.priority - b.priority || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id.localeCompare(b.id),
  );
  let remaining = Math.max(0, baseKobo);
  const lines: PlanLine[] = [];
  for (const rule of ordered) {
    const requestedKobo = amountFor(baseKobo, rule);
    if (requestedKobo <= 0) continue;
    const fits = requestedKobo <= remaining;
    if (fits) remaining -= requestedKobo;
    lines.push({
      id: rule.id,
      priority: rule.priority,
      requestedKobo,
      allocatedKobo: fits ? requestedKobo : 0,
      status: fits ? 'ALLOCATE' : 'SKIPPED_INSUFFICIENT_FUNDS',
      remainingAfterKobo: remaining,
    });
  }
  const totalPercentBps = rules.filter((r) => r.method === 'PERCENT').reduce((sum, r) => sum + r.value, 0);
  return {
    lines,
    totalAllocatedKobo: lines.reduce((sum, l) => sum + l.allocatedKobo, 0),
    remainingKobo: remaining,
    totalPercentBps,
    overAllocatedPercent: totalPercentBps > FULL_SALARY_BPS,
  };
}
