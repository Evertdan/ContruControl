import type { NextConfig } from 'next';

// The Content-Security-Policy changes on every response: see proxy.ts.
const headers = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
];

const config: NextConfig = {
  poweredByHeader: false,
  // Written into the build, so every record says which version left it.
  env: { APP_VERSION: process.env.APP_VERSION || 'local' },
  turbopack: { root: import.meta.dirname },
  headers: async () => [{ source: '/:path*', headers }],
};

export default config;
