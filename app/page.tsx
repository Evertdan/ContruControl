import { InstallApp } from '@/components/install-app';

/** What the app shows when it starts without a session. */
export default function HomePage() {
  return (
    <main className="cc-splash">
      <h1>
        {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
        <img src="/brand/logo-vertical-inverse.svg" alt="ContruControl" width={220} />
      </h1>
      <p>Tu obra, bajo control.</p>
      <InstallApp />
    </main>
  );
}
