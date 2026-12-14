import { NextResponse, type NextRequest } from 'next/server';

const PROXY_SECRET_HEADER = 'x-paysplit-proxy-secret';
const CLIENT_IP_HEADER = 'x-paysplit-client-ip';

/**
 * Runs on /api/* before the rewrite to the API. Passes the visitor's address (Vercel sets x-forwarded-for
 * itself and overwrites what the browser sends) with a shared secret, so the API can rate-limit and audit
 * by person rather than by the web host's address. A visitor can never supply these headers: they are
 * removed first and only set here.
 */
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete(PROXY_SECRET_HEADER);
  headers.delete(CLIENT_IP_HEADER);
  const secret = process.env.PROXY_SECRET;
  const ip = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (secret && ip) {
    headers.set(PROXY_SECRET_HEADER, secret);
    headers.set(CLIENT_IP_HEADER, ip);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: '/api/:path*' };
