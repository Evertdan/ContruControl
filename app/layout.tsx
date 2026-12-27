import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import './styles/tokens.css';
import './styles/components.css';

const inter = localFont({
  src: './fonts/inter-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-inter',
  fallback: ['system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
});

export const metadata: Metadata = { title: 'ContruControl', description: 'Cotiza y controla tus obras.', appleWebApp: { title: 'ContruControl' } };
export const viewport: Viewport = { themeColor: '#222a32' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // each response needs its own nonce, so no page is built in advance
  return (
    <html lang="es-MX" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
