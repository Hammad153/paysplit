import { describe, expect, it } from 'vitest';
import { PAYSTACK_REFERENCE, transferReference } from './transfer-reference';

describe('transferReference', () => {
  it('meets the Paystack format: lowercase alphanumerics, dash, underscore, 16+ chars', () => {
    const ref = transferReference('9F3A2B1C-0000-4000-8000-ABCDEF123456', 3, 1_797_000_000_000);
    expect(ref).toMatch(PAYSTACK_REFERENCE);
    expect(ref).toBe(ref.toLowerCase());
  });

  it('differs per rule position within one run', () => {
    const now = 1_797_000_000_000;
    expect(transferReference('9f3a2b1c-x', 1, now)).not.toBe(transferReference('9f3a2b1c-x', 2, now));
  });
});
