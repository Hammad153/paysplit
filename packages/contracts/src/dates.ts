export const APP_TIME_ZONE = 'Africa/Lagos';

/** Formats an ISO timestamp or Date in the Nigeria (Africa/Lagos) timezone. */
export function formatDate(input: string | Date, includeTime = false): string {
  const parsedDate = typeof input === 'string' ? new Date(input) : input;
  const formatOptions: Intl.DateTimeFormatOptions = {
    timeZone: APP_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  };

  if (includeTime) {
    formatOptions.hour = 'numeric';
    formatOptions.minute = '2-digit';
    formatOptions.hour12 = true;
  }

  return new Intl.DateTimeFormat('en-GB', formatOptions).format(parsedDate);
}

function buildClampedUtcDate(year: number, monthIndex: number, targetDay: number): Date {
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(targetDay, daysInMonth)));
}

/**
 * Computes the next expected salary date for a given day of month (1–31),
 * clamping to the last day of shorter months. Used for display/reminders only.
 */
export function nextSalaryDate(salaryDay: number, referenceDate: Date = new Date()): Date {
  const todayUtc = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate()),
  );
  const currentMonthCandidate = buildClampedUtcDate(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), salaryDay);

  if (currentMonthCandidate >= todayUtc) {
    return currentMonthCandidate;
  }
  return buildClampedUtcDate(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth() + 1, salaryDay);
}

export type SalaryCycleStatus = 'NOT_SET' | 'UPCOMING' | 'AWAITED' | 'RECEIVED';

/** Days before the expected date in which an arriving salary still counts for that cycle (early payroll). */
const EARLY_PAYMENT_WINDOW_DAYS = 5;

/**
 * Where the user is in their monthly pay cycle. The expected date is an estimate only: AWAITED means the
 * date has passed without a confirmed salary, and nothing may be shown as split or completed until a
 * payment is actually confirmed.
 */
export function salaryCycle(
  salaryDay: number | null,
  lastPaymentAt: Date | null,
  now: Date = new Date(),
): { status: SalaryCycleStatus; expectedDate: Date; nextExpectedDate: Date } {
  if (!salaryDay) {
    return { status: 'NOT_SET', expectedDate: now, nextExpectedDate: now };
  }
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const thisMonth = buildClampedUtcDate(today.getUTCFullYear(), today.getUTCMonth(), salaryDay);
  const nextMonth = buildClampedUtcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, salaryDay);
  const windowStart = new Date(thisMonth.getTime() - EARLY_PAYMENT_WINDOW_DAYS * 86_400_000);
  const receivedThisCycle = !!lastPaymentAt && lastPaymentAt >= windowStart;
  if (receivedThisCycle) return { status: 'RECEIVED', expectedDate: thisMonth, nextExpectedDate: nextMonth };
  if (thisMonth > today) return { status: 'UPCOMING', expectedDate: thisMonth, nextExpectedDate: thisMonth };
  return { status: 'AWAITED', expectedDate: thisMonth, nextExpectedDate: nextMonth };
}
