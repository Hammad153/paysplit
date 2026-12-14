import { describe, expect, it } from 'vitest';
import type { PaymentProvider, VerificationProvider } from '../providers/ports';
import { ProvidersService, regionOf } from './providers.service';

const nigeria = { name: 'dojah', configured: true } as VerificationProvider;
const router = new ProvidersService({ name: 'paystack' } as PaymentProvider, nigeria);

describe('region router', () => {
  it('maps Nigeria (and a missing country) to the Nigeria path, anything else to international', () => {
    expect(regionOf('NG')).toBe('NIGERIA');
    expect(regionOf(null)).toBe('NIGERIA');
    expect(regionOf('GB')).toBe('INTERNATIONAL');
  });
  it('returns the Nigeria adapter for Nigerian users', () => {
    expect(router.verificationFor({ country: 'NG' })).toBe(nigeria);
  });
  it('refuses a region with no adapter instead of sending it to the wrong provider', () => {
    expect(() => router.verificationFor({ country: 'GB' })).toThrow(expect.objectContaining({ code: 'KYC_REGION_UNSUPPORTED' }));
  });
});
