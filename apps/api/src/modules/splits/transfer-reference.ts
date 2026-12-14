export const PAYSTACK_REFERENCE = /^[a-z0-9_-]{16,}$/;

/** Generates a Paystack-compliant lowercase transfer reference (>= 16 chars). */
export function transferReference(runId: string, itemPosition: number, timestampMs: number = Date.now()): string {
  const runPrefix = runId.slice(0, 8);
  const timeSuffix = timestampMs.toString(36);
  return `ps-${runPrefix}-${itemPosition}-${timeSuffix}`.toLowerCase();
}
