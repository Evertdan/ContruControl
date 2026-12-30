import Link from 'next/link';
import { InstallApp } from '@/components/install-app';
import { OpenOffline } from '@/components/open-offline';
import { Welcome } from '@/components/welcome';

/** What the app shows when it starts without a session. */
export default function HomePage() {
  return (
    <><OpenOffline /><Welcome><main className="cc-splash">
      <h1>
        {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
        <img src="/brand/logo-vertical-inverse.svg" alt="ContruControl" width={220} />
      </h1>
      <p>Tu obra, bajo control.</p>
      <Link className="cc-btn cc-btn--primary" href="/entrar">Entrar</Link>
      <InstallApp />
    </main></Welcome></>
  );
}
