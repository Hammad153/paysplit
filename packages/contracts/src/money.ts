const KOBO_PER_NAIRA = 100;
const BASIS_POINTS_SCALE = 10_000;

/**
 * Formats an integer amount in kobo as Nigerian Naira (e.g., ₦1,250.50).
 * All monetary arithmetic in PaySplit uses integer minor units.
 */
export function formatNaira(amountInKobo: number, options: { sign?: boolean } = {}): string {
  const isNegative = amountInKobo < 0;
  const absoluteKobo = Math.abs(amountInKobo);
  const wholeNaira = Math.floor(absoluteKobo / KOBO_PER_NAIRA);
  const remainderKobo = absoluteKobo % KOBO_PER_NAIRA;

  const formattedWhole = wholeNaira.toLocaleString('en-NG');
  const decimalSuffix = remainderKobo > 0 ? `.${String(remainderKobo).padStart(2, '0')}` : '';

  let prefix = '';
  if (isNegative) {
    prefix = '-';
  } else if (options.sign && amountInKobo > 0) {
    prefix = '+';
  }

  return `${prefix}₦${formattedWhole}${decimalSuffix}`;
}

/**
 * Parses a user-entered Naira string (e.g., "1,250.50" or "₦1250") into integer kobo.
 * Returns null if the input is malformed or exceeds safe integer bounds.
 */
export function parseNairaToKobo(rawAmount: string): number | null {
  const sanitized = rawAmount.replace(/[₦,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(sanitized)) {
    return null;
  }

  const [wholePart, fractionalPart = ''] = sanitized.split('.');
  const paddedFraction = fractionalPart.padEnd(2, '0');
  const totalKobo = Number(wholePart) * KOBO_PER_NAIRA + Number(paddedFraction);

  return Number.isSafeInteger(totalKobo) ? totalKobo : null;
}

/**
 * Computes a percentage of `baseKobo` where `basisPoints` is scaled by 100 (1% = 100 bps).
 * Always floors the result so total allocations never exceed available funds.
 */
export function percentOf(baseKobo: number, basisPoints: number): number {
  return Math.floor((baseKobo * basisPoints) / BASIS_POINTS_SCALE);
}

/** Formats basis points as a human-readable percentage string (e.g., 1250 -> "12.50%"). */
export function formatPercent(basisPoints: number): string {
  const percentage = basisPoints / KOBO_PER_NAIRA;
  const formatted = Number.isInteger(percentage) ? String(percentage) : percentage.toFixed(2);
  return `${formatted}%`;
}

/** Masks an account number, preserving only the trailing 4 digits. */
export function maskAccount(accountNumber: string): string {
  if (accountNumber.length <= 4) {
    return accountNumber;
  }
  return `•••••${accountNumber.slice(-4)}`;
}
