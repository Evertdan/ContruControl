import type { MetadataRoute } from 'next';

// The brand colors of app/styles/tokens.css: Android paints with them while the app starts.
export default function manifest(): MetadataRoute.Manifest {
  const icon = (size: number, purpose: 'any' | 'maskable') => ({ src: `/brand/app-icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose });
  return {
    id: '/',
    name: 'ContruControl',
    short_name: 'ContruControl',
    description: 'Cotiza y controla tus obras.',
    lang: 'es-MX',
    start_url: '/',
    display: 'standalone',
    background_color: '#222a32',
    theme_color: '#222a32',
    icons: [icon(192, 'any'), icon(512, 'any'), icon(192, 'maskable'), icon(512, 'maskable')],
  };
}
