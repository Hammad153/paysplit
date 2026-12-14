/**
 * Provider ports. Domain code depends only on these interfaces, never on a vendor SDK, so a second
 * payment or identity provider (another region, another vendor) is a new adapter, not a rewrite.
 */
export interface Bank {
  code: string;
  name: string;
}

export interface CollectionAccountResult {
  customerRef: string;
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
  /** false when the provider assigns the account asynchronously (a webhook follows). */
  ready: boolean;
}

export type TransferOutcome =
  | { state: 'success'; providerRef: string | null }
  | { state: 'pending'; providerRef: string | null }
  | { state: 'failed'; providerRef: string | null; reason: string; /** Provider says money already sent came back. */ reversed?: boolean }
  /** Network error or timeout: we do not know. Never retry blindly; reconcile with getTransfer first. */
  | { state: 'unknown'; reason: string }
  | { state: 'not_found' };

export type NormalisedEvent =
  | { type: 'collection.received'; eventKey: string; customerRef: string; amountKobo: number; senderName: string | null; occurredAt: Date }
  | { type: 'collection_account.assigned'; eventKey: string; customerRef: string; accountNumber: string; accountName: string; bankName: string }
  | { type: 'collection_account.failed'; eventKey: string; customerRef: string; reason: string }
  | { type: 'transfer.succeeded' | 'transfer.failed' | 'transfer.reversed'; eventKey: string; reference: string; reason: string | null }
  | { type: 'ignored'; eventKey: string; providerType: string };

export interface PaymentProvider {
  readonly name: string;
  createCollectionAccount(input: { email: string; firstName: string; lastName: string; phone: string | null }): Promise<CollectionAccountResult>;
  listBanks(): Promise<Bank[]>;
  resolveAccount(bankCode: string, accountNumber: string): Promise<{ accountName: string }>;
  createRecipient(input: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }>;
  transfer(input: { amountKobo: number; recipientCode: string; reference: string; narration: string }): Promise<TransferOutcome>;
  getTransfer(reference: string): Promise<TransferOutcome>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(rawBody: Buffer): NormalisedEvent;
}

export interface IdentityRecord {
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  providerRef: string | null;
}

export interface VerificationProvider {
  readonly name: string;
  readonly configured: boolean;
  lookupIdentity(idType: 'BVN' | 'NIN', idNumber: string): Promise<IdentityRecord>;
  /** Liveness + face match of a selfie against the identity photo. */
  /**
   * True for a provider's published sandbox number while pointed at its sandbox. Every tester shares that
   * number, so the one-identity-per-account rule does not apply to it. Never true against a live service.
   */
  isSharedTestId?(idType: 'BVN' | 'NIN', idNumber: string): boolean;
  verifySelfie(idType: 'BVN' | 'NIN', idNumber: string, selfieBase64: string): Promise<{ live: boolean; match: boolean; confidence: number; providerRef: string | null }>;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}
export interface MailProvider {
  readonly name: string;
  send(msg: MailMessage): Promise<{ id: string | null }>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
export const VERIFICATION_PROVIDER = Symbol('VERIFICATION_PROVIDER');
export const MAIL_PROVIDER = Symbol('MAIL_PROVIDER');

export class ProviderError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly retryable: boolean,
    public readonly userMessage = 'The provider could not complete this request. Please try again shortly.',
  ) {
    super(`[${provider}] ${message}`);
  }
}
