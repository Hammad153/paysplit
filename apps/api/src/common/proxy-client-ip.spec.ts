import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER, proxyClientIp } from './proxy-client-ip';

const SECRET = 'a'.repeat(40);
function run(secret: string | undefined, headers: Record<string, string>) {
  const req = { ip: '76.76.21.9', headers: { ...headers } } as unknown as Request;
  let called = false;
  proxyClientIp(secret)(req, {} as Response, () => (called = true));
  return { req, called };
}

describe('client address behind the web proxy', () => {
  it('uses the forwarded visitor address when the shared secret matches', () => {
    const { req, called } = run(SECRET, { [PROXY_SECRET_HEADER]: SECRET, [CLIENT_IP_HEADER]: '102.89.4.7' });
    expect(called).toBe(true);
    expect(req.ip).toBe('102.89.4.7');
    expect(req.headers[PROXY_SECRET_HEADER]).toBeUndefined();
  });
  it('ignores a forged address when the secret is wrong or missing', () => {
    expect(run(SECRET, { [PROXY_SECRET_HEADER]: 'b'.repeat(40), [CLIENT_IP_HEADER]: '1.2.3.4' }).req.ip).toBe('76.76.21.9');
    expect(run(SECRET, { [CLIENT_IP_HEADER]: '1.2.3.4' }).req.ip).toBe('76.76.21.9');
  });
  it('ignores a value that is not an IP address', () => {
    expect(run(SECRET, { [PROXY_SECRET_HEADER]: SECRET, [CLIENT_IP_HEADER]: 'evil, 1.2.3.4' }).req.ip).toBe('76.76.21.9');
  });
  it('does nothing when no secret is configured, even if the headers are sent', () => {
    const { req } = run(undefined, { [PROXY_SECRET_HEADER]: SECRET, [CLIENT_IP_HEADER]: '1.2.3.4' });
    expect(req.ip).toBe('76.76.21.9');
    expect(req.headers[CLIENT_IP_HEADER]).toBeUndefined();
  });
});
