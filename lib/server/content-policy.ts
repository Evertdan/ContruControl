/**
 * Content-Security-Policy of one response. It runs files of this server and inline scripts with
 * its nonce. Without 'strict-dynamic', which would also run scripts that a page adds later.
 */
export function contentPolicy(nonce: string, development: boolean, storageEndpoint?: string): string {
  // The browser uploads and shows the private files directly from their storage.
  const storage = storageEndpoint ? ` ${new URL(storageEndpoint).origin}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${development ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${development ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    // Bars and color samples set their size or color in the style attribute.
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data:${storage}`,
    `connect-src 'self'${storage}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
