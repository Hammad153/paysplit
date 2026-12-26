import { callJson } from './http';
import { IdentityRecord, ProviderError, VerificationProvider } from './ports';

interface DojahApiEnvelope<T> {
  entity?: T;
  error?: string;
}

export const DOJAH_SANDBOX_IDS: Record<'BVN' | 'NIN', string> = {
  NIN: '70123456789',
  BVN: '22222222222',
};

const DOJAH_SANDBOX_HOSTNAME = 'sandbox.dojah.io';
const DOJAH_TIMEOUT_MS = 30_000;

/** Dojah KYC adapter for Nigerian BVN/NIN lookup and selfie liveness verification. */
export class DojahVerificationProvider implements VerificationProvider {
  readonly name = 'dojah';

  constructor(
    private readonly appId: string | undefined,
    private readonly secretKey: string | undefined,
    private readonly baseUrl: string,
  ) {}

  get configured(): boolean {
    return Boolean(this.appId && this.secretKey);
  }

  isSharedTestId(idType: 'BVN' | 'NIN', idNumber: string): boolean {
    return new URL(this.baseUrl).hostname === DOJAH_SANDBOX_HOSTNAME && DOJAH_SANDBOX_IDS[idType] === idNumber;
  }

  private async requestEntity<T>(method: string, path: string, payload?: unknown): Promise<T> {
    if (!this.configured) {
      throw new ProviderError(
        this.name,
        'not configured',
        false,
        'Identity verification is not switched on yet. Please try again later.',
      );
    }

    const response = await callJson<DojahApiEnvelope<T>>(this.name, `${this.baseUrl}${path}`, {
      method,
      timeoutMs: DOJAH_TIMEOUT_MS,
      headers: {
        AppId: this.appId!,
        Authorization: this.secretKey!,
        'Content-Type': 'application/json',
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });

    if (response.status >= 400 || !response.body?.entity) {
      const errorMessage = response.body?.error ?? `HTTP ${response.status}`;
      const userHint =
        response.status === 404
          ? new URL(this.baseUrl).hostname === DOJAH_SANDBOX_HOSTNAME
            ? 'This sandbox could not find that number. Use a Dojah sandbox test BVN or NIN; real IDs cannot be verified here.'
            : 'We could not find a record for that number.'
          : 'We could not verify that number. Check it and try again.';
      throw new ProviderError(this.name, errorMessage, false, userHint);
    }

    return response.body.entity;
  }

  async lookupIdentity(idType: 'BVN' | 'NIN', idNumber: string): Promise<IdentityRecord> {
    const endpoint =
      idType === 'BVN' ? `/api/v1/kyc/bvn/full?bvn=${idNumber}` : `/api/v1/kyc/nin?nin=${idNumber}`;
    const entity = await this.requestEntity<{ first_name: string; last_name: string; date_of_birth?: string }>(
      'GET',
      endpoint,
    );

    return {
      firstName: entity.first_name ?? '',
      lastName: entity.last_name ?? '',
      dateOfBirth: entity.date_of_birth ?? null,
      providerRef: null,
    };
  }

  async verifySelfie(idType: 'BVN' | 'NIN', idNumber: string, selfieBase64: string) {
    const livenessResult = await this.requestEntity<{ liveness?: { liveness_check?: boolean } }>(
      'POST',
      '/api/v1/ml/liveness',
      { image: selfieBase64 },
    );

    const isLive = livenessResult.liveness?.liveness_check === true;
    if (!isLive) {
      return { live: false, match: false, confidence: 0, providerRef: null };
    }

    const verifyPath = idType === 'BVN' ? '/api/v1/kyc/bvn/verify' : '/api/v1/kyc/nin/verify';
    const idField = idType === 'BVN' ? 'bvn' : 'nin';
    const matchResult = await this.requestEntity<{ selfie_verification?: { match?: boolean; confidence_value?: number } }>(
      'POST',
      verifyPath,
      { [idField]: idNumber, selfie_image: selfieBase64 },
    );

    const confidence = Number(matchResult.selfie_verification?.confidence_value ?? 0);
    return {
      live: isLive,
      match: matchResult.selfie_verification?.match === true,
      confidence,
      providerRef: null,
    };
  }
}

/** Local/test verification adapter that approves well-formed inputs (blocked in production). */
export class NoopVerificationProvider implements VerificationProvider {
  readonly name = 'noop';
  readonly configured = true;

  async lookupIdentity(): Promise<IdentityRecord> {
    return { firstName: '', lastName: '', dateOfBirth: null, providerRef: 'noop' };
  }

  async verifySelfie() {
    return { live: true, match: true, confidence: 99, providerRef: 'noop' };
  }
}
