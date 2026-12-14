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
