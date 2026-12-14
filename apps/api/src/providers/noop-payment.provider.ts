import { Bank, CollectionAccountResult, NormalisedEvent, PaymentProvider, TransferOutcome } from './ports';

const MOCK_NIGERIAN_BANKS: Bank[] = [
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '044', name: 'Access Bank' },
  { code: '057', name: 'Zenith Bank' },
  { code: '033', name: 'United Bank For Africa' },
  { code: '011', name: 'First Bank of Nigeria' },
];

/** In-memory payment adapter for local development and tests (blocked in production). */
export class NoopPaymentProvider implements PaymentProvider {
  readonly name = 'noop';

  async createCollectionAccount(input: { firstName: string; lastName: string }): Promise<CollectionAccountResult> {
    const accountDigits = String(Math.floor(1e9 + Math.random() * 8e9));
    return {
      customerRef: `NOOP_${accountDigits}`,
      accountNumber: accountDigits,
      accountName: `PAYSPLIT/${input.firstName} ${input.lastName}`.toUpperCase(),
      bankName: 'Test Bank',
      ready: true,
    };
  }

  async listBanks(): Promise<Bank[]> {
    return MOCK_NIGERIAN_BANKS;
  }

  async resolveAccount(_bankCode: string, accountNumber: string): Promise<{ accountName: string }> {
    return { accountName: `TEST ACCOUNT ${accountNumber.slice(-4)}` };
  }

  async createRecipient(input: { accountNumber: string }): Promise<{ recipientCode: string }> {
    return { recipientCode: `RCP_noop_${input.accountNumber}` };
  }

  async transfer(input: { reference: string }): Promise<TransferOutcome> {
    return { state: 'success', providerRef: `TRF_noop_${input.reference}` };
  }

  async getTransfer(reference: string): Promise<TransferOutcome> {
    return { state: 'success', providerRef: `TRF_noop_${reference}` };
  }

  verifyWebhook(): boolean {
    return false;
  }

  parseWebhook(): NormalisedEvent {
    throw new Error('Noop provider does not receive webhooks');
  }
}
