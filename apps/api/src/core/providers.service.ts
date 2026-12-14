import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/errors';
import { PAYMENT_PROVIDER, PaymentProvider, VERIFICATION_PROVIDER, VerificationProvider } from '../providers/ports';

export type KycRegion = 'NIGERIA' | 'INTERNATIONAL';

export function regionOf(countryCode: string | null | undefined): KycRegion {
  return !countryCode || countryCode === 'NG' ? 'NIGERIA' : 'INTERNATIONAL';
}

/**
 * Routes payment and verification calls to the appropriate regional provider adapter,
 * keeping domain services decoupled from vendor SDKs.
 */
@Injectable()
export class ProvidersService {
  private readonly verificationAdapters: Partial<Record<KycRegion, VerificationProvider>>;

  constructor(
    @Inject(PAYMENT_PROVIDER) private readonly paymentAdapter: PaymentProvider,
    @Inject(VERIFICATION_PROVIDER) nigeriaVerifier: VerificationProvider,
  ) {
    this.verificationAdapters = { NIGERIA: nigeriaVerifier };
  }

  paymentFor(_user: { country?: string | null }): PaymentProvider {
    return this.paymentAdapter;
  }

  verificationFor(user: { country?: string | null }): VerificationProvider {
    const adapter = this.verificationAdapters[regionOf(user.country)];
    if (!adapter) {
      throw new AppError('KYC_REGION_UNSUPPORTED', 'Identity verification is not available in your country yet.', 422);
    }
    return adapter;
  }

  paymentByName(providerName: string): PaymentProvider | null {
    return this.paymentAdapter.name === providerName ? this.paymentAdapter : null;
  }
}
