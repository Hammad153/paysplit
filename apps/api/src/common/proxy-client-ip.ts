import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

export const PROXY_SECRET_HEADER = 'x-paysplit-proxy-secret';
export const CLIENT_IP_HEADER = 'x-paysplit-client-ip';

function hashSecret(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Middleware that accepts a forwarded client IP from the web host only when
 * accompanied by a matching `PROXY_SECRET`, stripping both headers afterward.
 */
export function proxyClientIp(sharedSecret: string | undefined) {
  const expectedDigest = sharedSecret ? hashSecret(sharedSecret) : null;

  return (request: Request, _response: Response, next: NextFunction) => {
    const providedSecret = request.headers[PROXY_SECRET_HEADER];
    const forwardedIp = request.headers[CLIENT_IP_HEADER];

    const hasValidSecret =
      expectedDigest !== null &&
      typeof providedSecret === 'string' &&
      timingSafeEqual(hashSecret(providedSecret), expectedDigest);

    if (hasValidSecret && typeof forwardedIp === 'string' && isIP(forwardedIp.trim())) {
      Object.defineProperty(request, 'ip', { value: forwardedIp.trim(), configurable: true });
    }

    delete request.headers[PROXY_SECRET_HEADER];
    delete request.headers[CLIENT_IP_HEADER];
    next();
  };
}
