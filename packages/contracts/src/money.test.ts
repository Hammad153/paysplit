import { describe, expect, it } from 'vitest';
import { formatNaira, parseNairaToKobo, percentOf, maskAccount } from './money';
import { nextSalaryDate } from './dates';

describe('money', () => {
  it('formats kobo as naira', () => {
    expect(formatNaira(85_000_000)).toBe('₦850,000');
    expect(formatNaira(150)).toBe('₦1.50');
    expect(formatNaira(-500)).toBe('-₦5');
    expect(formatNaira(500, { sign: true })).toBe('+₦5');
  });
  it('parses naira into kobo and rejects junk', () => {
    expect(parseNairaToKobo('1,250.5')).toBe(125_050);
    expect(parseNairaToKobo('₦850000')).toBe(85_000_000);
    expect(parseNairaToKobo('12.345')).toBeNull();
    expect(parseNairaToKobo('-5')).toBeNull();
    expect(parseNairaToKobo('')).toBeNull();
  });
  it('rounds percentages down to the kobo', () => {
    expect(percentOf(100_001, 3_333)).toBe(33_330);
    expect(percentOf(85_000_000, 1_500)).toBe(12_750_000);
  });
  it('masks account numbers', () => expect(maskAccount('0123456789')).toBe('•••••6789'));
});

describe('nextSalaryDate', () => {
  it('clamps day 31 to the end of a short month', () => {
    expect(nextSalaryDate(31, new Date('2026-02-10T00:00:00Z')).toISOString().slice(0, 10)).toBe('2026-02-28');
  });
  it('rolls to next month once the day has passed', () => {
    expect(nextSalaryDate(5, new Date('2026-12-09T00:00:00Z')).toISOString().slice(0, 10)).toBe('2027-01-05');
  });
});
