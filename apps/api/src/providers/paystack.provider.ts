import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { callJson } from './http';
import { Bank, CollectionAccountResult, NormalisedEvent, PaymentProvider, ProviderError, TransferOutcome } from './ports';

interface PaystackEnvelope<T> {
  status: boolean;
  message: string;
  data: T;
}

const PAYSTACK_API_BASE = 'https://api.paystack.co';
const BANK_CACHE_TTL_MS = 6 * 3600_000;
const FAILED_TRANSFER_STATUSES = new Set(['failed', 'reversed', 'abandoned', 'rejected']);

/** Stable key for events the provider gives no identifier for: the same bytes always map to the same key. */
const bodyDigest = (rawBody: Buffer) => createHash('sha256').update(rawBody).digest('hex').slice(0, 32);

/** Paystack payment adapter for DVAs, bank resolution, transfer recipients, and payouts. */
export class PaystackPaymentProvider implements PaymentProvider {
  readonly name = 'paystack';
  private cachedBanks: { fetchedAt: number; banks: Bank[] } | null = null;

  constructor(
    private readonly secretKey: string,
    private readonly preferredBank: string,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: PaystackEnvelope<T> }> {
    return callJson<PaystackEnvelope<T>>(this.name, `${PAYSTACK_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  private unwrapData<T>(response: { status: number; body: PaystackEnvelope<T> }, actionLabel: string): T {
    if (response.status >= 400 || !response.body?.status) {
      const detail = response.body?.message ?? String(response.status);
      throw new ProviderError(this.name, `${actionLabel} failed: ${detail}`, false, response.body?.message ?? `${actionLabel} failed`);
    }
    return response.body.data;
  }

  async createCollectionAccount(input: {
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
  }): Promise<CollectionAccountResult> {
    const customer = this.unwrapData(
      await this.request<{ customer_code: string }>('POST', '/customer', {
        email: input.email,
        first_name: input.firstName,
        last_name: input.lastName,
        phone: input.phone ?? undefined,
      }),
      'Create customer',
    );

    const dvaResponse = await this.request<{ account_number: string; account_name: string; bank: { name: string } }>(
      'POST',
      '/dedicated_account',
      {
        customer: customer.customer_code,
        preferred_bank: this.preferredBank,
      },
    );
    const dvaData = this.unwrapData(dvaResponse, 'Create dedicated account');

    return {
      customerRef: customer.customer_code,
      accountNumber: dvaData?.account_number ?? null,
      accountName: dvaData?.account_name ?? null,
      bankName: dvaData?.bank?.name ?? null,
      ready: Boolean(dvaData?.account_number),
    };
  }

  async listBanks(): Promise<Bank[]> {
    if (this.cachedBanks && Date.now() - this.cachedBanks.fetchedAt < BANK_CACHE_TTL_MS) {
      return this.cachedBanks.banks;
    }

    const rawBanks = this.unwrapData(
      await this.request<{ name: string; code: string; active: boolean }[]>('GET', '/bank?country=nigeria&perPage=200'),
      'List banks',
    );

    const activeBanks = rawBanks
      .filter((entry) => entry.active !== false)
      .map((entry) => ({ code: entry.code, name: entry.name }));

    this.cachedBanks = { fetchedAt: Date.now(), banks: activeBanks };
    return activeBanks;
  }

  async resolveAccount(bankCode: string, accountNumber: string): Promise<{ accountName: string }> {
    const query = `account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`;
    const response = await this.request<{ account_name: string }>('GET', `/bank/resolve?${query}`);

    if (response.status === 422 || response.status === 400 || !response.body?.status) {
      throw new ProviderError(
        this.name,
        'resolve failed',
        false,
        'We could not find that account. Check the bank and account number.',
      );
    }
    return { accountName: response.body.data.account_name };
  }

  async createRecipient(input: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }> {
    const recipient = this.unwrapData(
      await this.request<{ recipient_code: string }>('POST', '/transferrecipient', {
        type: 'nuban',
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: 'NGN',
      }),
      'Create recipient',
    );
    return { recipientCode: recipient.recipient_code };
  }

  private mapTransferOutcome(status: string | undefined, providerRef: string | null, reason?: string): TransferOutcome {
    if (status === 'success') {
      return { state: 'success', providerRef };
    }
    if (status && FAILED_TRANSFER_STATUSES.has(status)) {
      return { state: 'failed', providerRef, reason: reason ?? `Transfer ${status}` };
    }
    return { state: 'pending', providerRef };
  }

  async transfer(input: {
    amountKobo: number;
    recipientCode: string;
    reference: string;
    narration: string;
  }): Promise<TransferOutcome> {
    try {
      const response = await this.request<{ status: string; transfer_code: string; reason?: string }>('POST', '/transfer', {
        source: 'balance',
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reference: input.reference,
        reason: input.narration,
        currency: 'NGN',
      });

      if (response.status >= 400 || !response.body?.status) {
        const message = response.body?.message ?? `HTTP ${response.status}`;
        if (/duplicate|already/i.test(message)) {
          return { state: 'unknown', reason: message };
        }
        return { state: 'failed', providerRef: null, reason: message };
      }

      if (response.body.data.status === 'otp') {
        return {
          state: 'failed',
          providerRef: response.body.data.transfer_code,
          reason: 'Transfers need OTP disabled on the Paystack integration',
        };
      }

      return this.mapTransferOutcome(response.body.data.status, response.body.data.transfer_code, response.body.data.reason);
    } catch (error) {
      return { state: 'unknown', reason: error instanceof Error ? error.message : 'unknown' };
    }
  }

  async getTransfer(reference: string): Promise<TransferOutcome> {
    try {
      const response = await this.request<{ status: string; transfer_code: string; reason?: string }>(
        'GET',
        `/transfer/verify/${encodeURIComponent(reference)}`,
      );

      if (response.status === 404 || (response.status === 400 && /not found/i.test(response.body?.message ?? ''))) {
        return { state: 'not_found' };
      }
      if (!response.body?.status) {
        return { state: 'unknown', reason: response.body?.message ?? `HTTP ${response.status}` };
      }
      return this.mapTransferOutcome(response.body.data.status, response.body.data.transfer_code, response.body.data.reason);
    } catch (error) {
      return { state: 'unknown', reason: error instanceof Error ? error.message : 'unknown' };
    }
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean {
    const signature = headers['x-paystack-signature'];
    if (typeof signature !== 'string' || !/^[a-f0-9]{128}$/.test(signature)) {
      return false;
    }
    const expectedMac = createHmac('sha512', this.secretKey).update(rawBody).digest();
    return timingSafeEqual(expectedMac, Buffer.from(signature, 'hex'));
  }

  parseWebhook(rawBody: Buffer): NormalisedEvent {
    const payload = JSON.parse(rawBody.toString('utf8')) as { event: string; data: Record<string, any> };
    const eventData = payload.data ?? {};

    switch (payload.event) {
      case 'charge.success':
        if (eventData.channel !== 'dedicated_nuban') {
          return {
            type: 'ignored',
            eventKey: `charge:${eventData.id ?? eventData.reference}`,
            providerType: payload.event,
          };
        }
        return {
          type: 'collection.received',
          eventKey: `charge:${eventData.id ?? eventData.reference}`,
          customerRef: String(eventData.customer?.customer_code ?? ''),
          amountKobo: Number(eventData.amount),
          senderName: eventData.authorization?.sender_name ?? eventData.authorization?.account_name ?? null,
          occurredAt: new Date(eventData.paid_at ?? eventData.paidAt ?? Date.now()),
        };

      case 'dedicatedaccount.assign.success':
        return {
          type: 'collection_account.assigned',
          eventKey: `dva:${eventData.customer?.customer_code}:${eventData.dedicated_account?.account_number}`,
          customerRef: String(eventData.customer?.customer_code ?? ''),
          accountNumber: String(eventData.dedicated_account?.account_number ?? ''),
          accountName: String(eventData.dedicated_account?.account_name ?? ''),
          bankName: String(eventData.dedicated_account?.bank?.name ?? ''),
        };

      case 'dedicatedaccount.assign.failed':
        return {
          type: 'collection_account.failed',
          eventKey: `dvafail:${eventData.customer?.customer_code}:${bodyDigest(rawBody)}`,
          customerRef: String(eventData.customer?.customer_code ?? ''),
          reason: 'Account assignment failed',
        };

      case 'transfer.success':
      case 'transfer.failed':
      case 'transfer.reversed': {
        const mappedType =
          payload.event === 'transfer.success'
            ? 'transfer.succeeded'
            : payload.event === 'transfer.failed'
              ? 'transfer.failed'
              : 'transfer.reversed';
        return {
          type: mappedType,
          eventKey: `${payload.event}:${eventData.reference}`,
          reference: String(eventData.reference),
          reason: eventData.reason ?? eventData.gateway_response ?? null,
        };
      }

      default:
        return {
          type: 'ignored',
          eventKey: `${payload.event}:${eventData.id ?? eventData.reference ?? bodyDigest(rawBody)}`,
          providerType: payload.event,
        };
    }
  }
}
