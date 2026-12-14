import { describe, expect, it } from 'vitest';
import { previewRule, type PreviewRule } from './rule-preview';

const t0 = '2026-01-01T00:00:00.000Z';
const rule = (over: Partial<PreviewRule> & Pick<PreviewRule, 'id'>): PreviewRule => ({
  method: 'FIXED',
  value: 0,
  priority: 1,
  createdAt: t0,
  ...over,
});

describe('previewRule', () => {
  it('reports the amount a fixed rule would move and what is left afterwards', () => {
    const p = previewRule(500_000, [], { method: 'FIXED', value: 120_000, priority: 1 });
    expect(p).toMatchObject({ status: 'OK', amountKobo: 120_000, remainingBeforeKobo: 500_000, remainingAfterKobo: 380_000 });
  });

  it('floors percentage rules with the shared rounding (100,001 kobo at 33.33%)', () => {
    const p = previewRule(100_001, [], { method: 'PERCENT', value: 3_333, priority: 1 });
    expect(p.amountKobo).toBe(33_330);
  });

  it('only counts rules that run before it as already spent', () => {
    const others = [
      rule({ id: 'a', value: 200_000, priority: 1 }),
      rule({ id: 'b', value: 400_000, priority: 3 }),
    ];
    const p = previewRule(500_000, others, { method: 'FIXED', value: 250_000, priority: 2 });
    expect(p.remainingBeforeKobo).toBe(300_000);
    expect(p.status).toBe('OK');
  });

  it('warns when earlier rules leave too little money', () => {
    const others = [rule({ id: 'a', value: 450_000, priority: 1 })];
    const p = previewRule(500_000, others, { method: 'FIXED', value: 100_000, priority: 2 });
    expect(p.status).toBe('EXCEEDS_REMAINING');
    expect(p.shortfallKobo).toBe(50_000);
  });

  it('a new rule loses a priority tie to existing rules; an edited rule keeps its own place', () => {
    const others = [rule({ id: 'a', value: 300_000, priority: 1 })];
    expect(previewRule(500_000, others, { method: 'FIXED', value: 300_000, priority: 1 }).status).toBe('EXCEEDS_REMAINING');
    const edited = previewRule(500_000, others, { method: 'FIXED', value: 300_000, priority: 1, id: 'z', createdAt: '2025-12-01T00:00:00.000Z' });
    expect(edited.status).toBe('OK');
  });

  it('ignores the rule being edited when it appears in the list', () => {
    const others = [rule({ id: 'me', value: 450_000, priority: 1 })];
    const p = previewRule(500_000, others, { id: 'me', method: 'FIXED', value: 100_000, priority: 1, createdAt: t0 });
    expect(p.status).toBe('OK');
  });

  it('flags active percentages that pass 100% of salary', () => {
    const others = [rule({ id: 'a', method: 'PERCENT', value: 7_000 })];
    const p = previewRule(1_000_000, others, { method: 'PERCENT', value: 3_500, priority: 2 });
    expect(p.status).toBe('OVER_100_PERCENT');
    expect(p.totalPercentBps).toBe(10_500);
  });

  it('says so when there is no salary to base the preview on', () => {
    expect(previewRule(0, [], { method: 'PERCENT', value: 1_000, priority: 1 }).status).toBe('NO_BASELINE');
  });

  it('ignores an empty or invalid draft amount', () => {
    expect(previewRule(500_000, [], { method: 'FIXED', value: Number.NaN, priority: 1 }).status).toBe('INCOMPLETE');
    expect(previewRule(500_000, [], { method: 'FIXED', value: 0, priority: 1 }).status).toBe('INCOMPLETE');
  });
});
