import { describe, expect, it } from 'vitest';
import { salaryCycle } from './dates';

const d = (s: string) => new Date(`${s}T12:00:00Z`);

describe('salaryCycle', () => {
  it('has no schedule when no expected day is set', () => {
    expect(salaryCycle(null, null, d('2026-03-10')).status).toBe('NOT_SET');
  });

  it('is upcoming before the expected day, pointing at this month', () => {
    const c = salaryCycle(25, null, d('2026-03-10'));
    expect(c.status).toBe('UPCOMING');
    expect(c.expectedDate.toISOString().slice(0, 10)).toBe('2026-03-25');
  });

  it('is still awaited once the day has passed with no salary, never "completed"', () => {
    const c = salaryCycle(5, d('2026-02-05'), d('2026-03-10'));
    expect(c.status).toBe('AWAITED');
    expect(c.expectedDate.toISOString().slice(0, 10)).toBe('2026-03-05');
  });

  it('is received when salary landed around this cycle, and the next date moves to next month', () => {
    const c = salaryCycle(5, d('2026-03-06'), d('2026-03-10'));
    expect(c.status).toBe('RECEIVED');
    expect(c.nextExpectedDate.toISOString().slice(0, 10)).toBe('2026-04-05');
  });

  it('uses the last day of short months', () => {
    const c = salaryCycle(31, null, d('2026-02-10'));
    expect(c.expectedDate.toISOString().slice(0, 10)).toBe('2026-02-28');
  });

  it('does not treat last month\'s salary as this cycle\'s', () => {
    expect(salaryCycle(28, d('2026-02-27'), d('2026-03-29')).status).toBe('AWAITED');
  });
});
