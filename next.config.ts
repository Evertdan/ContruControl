import type { NextConfig } from 'next';

// The Content-Security-Policy changes on every response: see proxy.ts.
const headers = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
];

// The address of a public quote is its key: search engines and other sites must not learn it.
const secret = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
];

const config: NextConfig = {
  poweredByHeader: false,
  // Written into the build, so every record says which version left it.
  env: { APP_VERSION: process.env.APP_VERSION || 'local' },
  turbopack: { root: import.meta.dirname },
  headers: async () => [{ source: '/:path*', headers }, ...['/cotizacion/:path*', '/api/public/:path*'].map((source) => ({ source, headers: secret }))],
};

export default config;
