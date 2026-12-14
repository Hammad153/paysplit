import { describe, expect, it } from 'vitest';
import { kycLivenessSchema } from './schemas';

const selfie = 'A'.repeat(1200);

describe('kycLivenessSchema avatarImage', () => {
  it('is optional', () => {
    expect(kycLivenessSchema.safeParse({ selfieImage: selfie }).success).toBe(true);
  });
  it('accepts plain base64', () => {
    expect(kycLivenessSchema.safeParse({ selfieImage: selfie, avatarImage: 'QUJD/+9=' }).success).toBe(true);
  });
  it('rejects a data URL or other non-base64 text', () => {
    expect(kycLivenessSchema.safeParse({ selfieImage: selfie, avatarImage: 'data:image/jpeg;base64,QUJD' }).success).toBe(false);
  });
  it('rejects an oversized thumbnail', () => {
    expect(kycLivenessSchema.safeParse({ selfieImage: selfie, avatarImage: 'A'.repeat(80_001) }).success).toBe(false);
  });
});
