import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://localhost:4100';
const dev = process.env.NODE_ENV !== 'production';

/**
 * Every script, style, image and request comes from this origin (the API is proxied under /api, fonts are
 * self-hosted by next/font). Next's hydration needs inline scripts; dev adds eval and the HMR socket.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * The browser only talks to this origin. /api/* is proxied to the API server, so the session cookie is
 * first-party, httpOnly, and never readable by page scripts.
 */
const config: NextConfig = {
  transpilePackages: ['@paysplit/contracts'],
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: CSP },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default config;
