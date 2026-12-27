'use client';
import { useState, useSyncExternalStore } from 'react';
import { installOffer, onInstallOffer } from './install-offer';
import { Button } from './ui/button';
import { Icon } from './ui/icon';
import { Sheet } from './ui/sheet';

const key = 'cc-install-answered';
/** A browser that blocks its storage throws: then the offer is only not remembered. */
const wasAnswered = () => { try { return localStorage.getItem(key) !== null; } catch { return false; } };
const remember = () => { try { localStorage.setItem(key, 'yes'); } catch { /* see above */ } };
/** iPadOS says it is a Mac, but no Mac has a touch screen. */
const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true);

const never = () => () => {};
/** What only the browser knows, with the value the server uses. */
const useBrowser = (read: () => boolean, onServer: boolean) => useSyncExternalStore(never, read, () => onServer);

/** Offers once to install the app. Android and desktop have a button; on iPhone and iPad only the person can do it. */
export function InstallApp() {
  const offer = useSyncExternalStore(onInstallOffer, installOffer, () => undefined);
  const byHand = useBrowser(isIos, false);
  const installed = useBrowser(isInstalled, true);
  const answered = useBrowser(wasAnswered, true);
  const [closed, setClosed] = useState(false);

  const close = () => { remember(); setClosed(true); };
  const install = () => { void offer?.prompt(); close(); };
  return (
    <Sheet open={!installed && !answered && !closed && (byHand || offer !== undefined)} title="Instala ContruControl" onClose={close}>
      <div className="cc-install">
        {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
        <img src="/brand/app-icon.svg" alt="" width={64} height={64} />
        <p>{byHand ? 'En Safari, toca Compartir y elige “Agregar a inicio”.' : 'Ábrela desde tu pantalla de inicio.'}</p>
      </div>
      {!byHand && <Button onClick={install}><Icon name="download" />Instalar</Button>}
      <Button variant="secondary" onClick={close}>{byHand ? 'Entendido' : 'Ahora no'}</Button>
    </Sheet>
  );
}
