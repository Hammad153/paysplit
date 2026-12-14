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

describe('allocate: never spends more than is available', () => {
  const rule = (id: string, value: number, priority: number) => ({ id, name: id, method: 'FIXED' as const, value, priority, createdAt: new Date(0), destinationType: 'WALLET' as const, destinationId: id });

  it('uses the smaller of the payment and the balance actually in the account', () => {
    const { allocations, remainingKobo } = allocate(100_000, 60_000, [rule('a', 50_000, 1), rule('b', 50_000, 2)]);
    expect(allocations.map((a) => a.status)).toEqual(['ALLOCATE', 'SKIPPED_INSUFFICIENT_FUNDS']);
    expect(remainingKobo).toBe(10_000);
  });

  it('never allocates anything when the account holds nothing', () => {
    const { allocations } = allocate(100_000, 0, [rule('a', 1, 1)]);
    expect(allocations[0]!.status).toBe('SKIPPED_INSUFFICIENT_FUNDS');
  });
});

import { previewPlan } from '@paysplit/contracts';

describe('frontend plan preview matches the server allocator', () => {
  it('agrees on every line for a mix of rules, ties and skips', () => {
    const base = new Date('2026-01-01T00:00:00Z');
    const specs = [
      { id: 'a', method: 'PERCENT' as const, value: 3333, priority: 2 },
      { id: 'b', method: 'FIXED' as const, value: 41_000, priority: 1 },
      { id: 'c', method: 'FIXED' as const, value: 90_000, priority: 3 },
      { id: 'd', method: 'PERCENT' as const, value: 2500, priority: 2 },
    ];
    const rules = specs.map((s, i) => ({ ...s, name: s.id, createdAt: new Date(base.getTime() + i * 1000), destinationType: 'WALLET' as const, destinationId: s.id }));
    const server = allocate(100_001, 100_001, rules);
    const client = previewPlan(100_001, rules.map((r) => ({ id: r.id, method: r.method, value: r.value, priority: r.priority, createdAt: r.createdAt.toISOString() })));
    expect(client.lines.map((l) => [l.id, l.requestedKobo, l.status])).toEqual(server.allocations.map((a) => [a.rule.id, a.amountKobo, a.status]));
    expect(client.remainingKobo).toBe(server.remainingKobo);
  });
});
