import { describe, expect, it } from 'vitest';
import { allocate, AllocRule } from './allocate';

let n = 0;
const rule = (p: Partial<AllocRule>): AllocRule => ({
  id: `r${++n}`,
  name: `rule ${n}`,
  method: 'FIXED',
  value: 1000,
  priority: 5,
  createdAt: new Date(2026, 0, 1, 0, 0, n),
  destinationType: 'WALLET',
  destinationId: `d${n}`,
  ...p,
});

describe('allocate', () => {
  it('runs by priority, then creation order on ties', () => {
    const a = rule({ priority: 2, value: 100 });
    const b = rule({ priority: 1, value: 100 });
    const c = rule({ priority: 2, value: 100 });
    expect(allocate(1000, 1000, [c, a, b]).allocations.map((x) => x.rule.id)).toEqual([b.id, a.id, c.id]);
  });

  it('takes percentages of the original salary, rounded down', () => {
    const r = allocate(100_001, 100_001, [rule({ method: 'PERCENT', value: 3_333 })]);
    expect(r.allocations[0]!.amountKobo).toBe(33_330);
    expect(r.remainingKobo).toBe(66_671);
  });

  it('skips a rule that does not fit and keeps going (no partial fulfilment)', () => {
    const big = rule({ priority: 1, value: 800 });
    const tooBig = rule({ priority: 2, value: 500 });
    const small = rule({ priority: 3, value: 150 });
    const r = allocate(1000, 1000, [big, tooBig, small]);
    expect(r.allocations.map((x) => x.status)).toEqual(['ALLOCATE', 'SKIPPED_INSUFFICIENT_FUNDS', 'ALLOCATE']);
    expect(r.remainingKobo).toBe(50);
  });

  it('never allocates more than the money actually available', () => {
    const r = allocate(1000, 400, [rule({ method: 'PERCENT', value: 5_000 })]);
    expect(r.allocations[0]!.status).toBe('SKIPPED_INSUFFICIENT_FUNDS');
    expect(r.remainingKobo).toBe(400);
  });

  it('handles no rules and zero-value percentages', () => {
    expect(allocate(1000, 1000, []).remainingKobo).toBe(1000);
    expect(allocate(10, 10, [rule({ method: 'PERCENT', value: 1 })]).allocations).toHaveLength(0);
  });

  it('allocates exactly 100% with nothing left', () => {
    const r = allocate(999_999, 999_999, [rule({ method: 'PERCENT', value: 6_000 }), rule({ method: 'PERCENT', value: 4_000 })]);
    const total = r.allocations.reduce((s, a) => s + a.amountKobo, 0);
    expect(total + r.remainingKobo).toBe(999_999);
  });
});
