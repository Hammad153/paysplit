import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaystackPaymentProvider } from './paystack.provider';

/**
 * These tests replace `fetch` with canned responses. They prove how the adapter maps responses and events;
 * they do NOT prove the canned shapes match the live Paystack sandbox (see docs/PRODUCTION_VERIFICATION.md).
 */
const KEY = 'sk_test_example_not_a_real_key';
const provider = new PaystackPaymentProvider(KEY, 'test-bank');
const reply = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
const sign = (raw: Buffer, key = KEY) => createHmac('sha512', key).update(raw).digest('hex');

afterEach(() => vi.unstubAllGlobals());

describe('transfer mapping', () => {
  const input = { amountKobo: 500_000, recipientCode: 'RCP_x', reference: 'ref-1', narration: 'rent' };

  it('maps success, failure statuses and in-flight statuses', async () => {
    reply(200, { status: true, message: 'ok', data: { status: 'success', transfer_code: 'TRF_1' } });
    expect(await provider.transfer(input)).toEqual({ state: 'success', providerRef: 'TRF_1' });
    reply(200, { status: true, message: 'ok', data: { status: 'reversed', transfer_code: 'TRF_1' } });
    expect(await provider.transfer(input)).toMatchObject({ state: 'failed' });
    reply(200, { status: true, message: 'ok', data: { status: 'pending', transfer_code: 'TRF_1' } });
    expect(await provider.transfer(input)).toEqual({ state: 'pending', providerRef: 'TRF_1' });
  });

  it('treats an OTP-gated transfer as failed with a clear reason, never as success', async () => {
    reply(200, { status: true, message: 'ok', data: { status: 'otp', transfer_code: 'TRF_2' } });
    expect(await provider.transfer(input)).toMatchObject({ state: 'failed', reason: expect.stringMatching(/OTP/) });
  });

  it('reports a duplicate reference as unknown so the caller reconciles instead of retrying blindly', async () => {
    reply(400, { status: false, message: 'Transfer with this reference already exists' });
    expect(await provider.transfer(input)).toMatchObject({ state: 'unknown' });
  });

  it('reports a network or 5xx failure as unknown, not failed (the money may have moved)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad gateway', { status: 502 })));
    expect((await provider.transfer(input)).state).toBe('unknown');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('socket hang up'); }));
    expect((await provider.transfer(input)).state).toBe('unknown');
  });

  it('a clean rejection is a definite failure', async () => {
    reply(400, { status: false, message: 'Insufficient balance' });
    expect(await provider.transfer(input)).toEqual({ state: 'failed', providerRef: null, reason: 'Insufficient balance' });
  });
});

describe('getTransfer reconciliation', () => {
  it('distinguishes not found from unknown', async () => {
    reply(404, { status: false, message: 'Transfer not found' });
    expect(await provider.getTransfer('r')).toEqual({ state: 'not_found' });
    reply(200, { status: false, message: 'weird' });
    expect((await provider.getTransfer('r')).state).toBe('unknown');
  });
  it('maps a verified transfer', async () => {
    reply(200, { status: true, message: 'ok', data: { status: 'success', transfer_code: 'TRF_9' } });
    expect(await provider.getTransfer('r')).toEqual({ state: 'success', providerRef: 'TRF_9' });
  });
});

describe('account resolution and recipients', () => {
  it('returns the account name, and a friendly error when the account is not found', async () => {
    reply(200, { status: true, message: 'ok', data: { account_name: 'ADA OBI' } });
    expect(await provider.resolveAccount('058', '0123456789')).toEqual({ accountName: 'ADA OBI' });
    reply(422, { status: false, message: 'Could not resolve account name' });
    await expect(provider.resolveAccount('058', '0000000000')).rejects.toMatchObject({ userMessage: expect.stringMatching(/could not find/i) });
  });
  it('creates a recipient and surfaces provider rejections without retrying', async () => {
    reply(200, { status: true, message: 'ok', data: { recipient_code: 'RCP_1' } });
    expect(await provider.createRecipient({ name: 'Ada', accountNumber: '0123456789', bankCode: '058' })).toEqual({ recipientCode: 'RCP_1' });
    reply(400, { status: false, message: 'Invalid bank' });
    await expect(provider.createRecipient({ name: 'Ada', accountNumber: '0123456789', bankCode: 'x' })).rejects.toMatchObject({ retryable: false });
  });
  it('lists only active banks', async () => {
    const fresh = new PaystackPaymentProvider(KEY, 'test-bank');
    reply(200, { status: true, message: 'ok', data: [{ name: 'A', code: '1', active: true }, { name: 'B', code: '2', active: false }] });
    expect((await fresh.listBanks()).map((b) => b.code)).toEqual(['1']);
  });
});

describe('webhook verification and parsing', () => {
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: 7, channel: 'dedicated_nuban', amount: 5_000_000, customer: { customer_code: 'CUS_1' }, authorization: { sender_name: 'ACME LTD' }, paid_at: '2026-01-25T09:00:00Z' } }));

  it('accepts only a correct HMAC-SHA512 of the raw bytes', () => {
    expect(provider.verifyWebhook(raw, { 'x-paystack-signature': sign(raw) })).toBe(true);
    expect(provider.verifyWebhook(raw, { 'x-paystack-signature': sign(raw, 'sk_test_other') })).toBe(false);
    expect(provider.verifyWebhook(Buffer.concat([raw, Buffer.from(' ')]), { 'x-paystack-signature': sign(raw) })).toBe(false);
    expect(provider.verifyWebhook(raw, {})).toBe(false);
    expect(provider.verifyWebhook(raw, { 'x-paystack-signature': 'abc' })).toBe(false);
  });

  it('parses a dedicated-account credit and ignores other charge channels', () => {
    expect(provider.parseWebhook(raw)).toMatchObject({ type: 'collection.received', eventKey: 'charge:7', customerRef: 'CUS_1', amountKobo: 5_000_000, senderName: 'ACME LTD' });
    const card = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: 8, channel: 'card' } }));
    expect(provider.parseWebhook(card).type).toBe('ignored');
  });

  it('parses assignment and transfer events', () => {
    const assigned = Buffer.from(JSON.stringify({ event: 'dedicatedaccount.assign.success', data: { customer: { customer_code: 'CUS_1' }, dedicated_account: { account_number: '9900112233', account_name: 'PAYSPLIT / ADA', bank: { name: 'Test Bank' } } } }));
    expect(provider.parseWebhook(assigned)).toMatchObject({ type: 'collection_account.assigned', accountNumber: '9900112233', bankName: 'Test Bank' });
    for (const [event, type] of [['transfer.success', 'transfer.succeeded'], ['transfer.failed', 'transfer.failed'], ['transfer.reversed', 'transfer.reversed']] as const) {
      const body = Buffer.from(JSON.stringify({ event, data: { reference: 'ref-1', reason: 'x' } }));
      expect(provider.parseWebhook(body)).toMatchObject({ type, reference: 'ref-1' });
    }
  });

  it('gives the same key to the same failure payload and different keys to different ones', () => {
    const a = Buffer.from(JSON.stringify({ event: 'dedicatedaccount.assign.failed', data: { customer: { customer_code: 'CUS_1' } } }));
    const b = Buffer.from(JSON.stringify({ event: 'dedicatedaccount.assign.failed', data: { customer: { customer_code: 'CUS_1' }, extra: 1 } }));
    const key = (x: Buffer) => (provider.parseWebhook(x) as { eventKey: string }).eventKey;
    expect(key(a)).toBe(key(Buffer.from(a)));
    expect(key(a)).not.toBe(key(b));
  });
});
