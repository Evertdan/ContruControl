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

function useInstall() {
  const offer = useSyncExternalStore(onInstallOffer, installOffer, () => undefined);
  const byHand = useBrowser(isIos, false);
  const installed = useBrowser(isInstalled, true);
  return { offer, byHand, canInstall: !installed && (byHand || offer !== undefined) };
}

/** The row of the menu, for who said "Ahora no". It is only there when it can do something. */
export function InstallLink() {
  const { canInstall } = useInstall();
  const [isOpen, setIsOpen] = useState(false);
  if (!canInstall) return null;
  return (
    <>
      <ul className="cc-links">
        <li>
          <button type="button" aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
            <span className="cc-list__icon cc-tone--neutral"><Icon name="download" size={24} /></span>
            <span><strong>Instalar la app</strong><span className="cc-note">Acceso desde tu pantalla de inicio</span></span>
            <Icon name="chevron" />
          </button>
        </li>
      </ul>
      {isOpen && <InstallApp isAsked onClose={() => setIsOpen(false)} />}
    </>
  );
}

/** Offers once to install the app, or whenever the person asks. Android and desktop have a button; on iPhone and iPad only the person can do it. */
export function InstallApp({ isAsked = false, onClose }: { isAsked?: boolean; onClose?: () => void }) {
  const { offer, byHand, canInstall } = useInstall();
  const answered = useBrowser(wasAnswered, true);
  const [closed, setClosed] = useState(false);

  const close = () => { remember(); setClosed(true); onClose?.(); };
  const install = () => { void offer?.prompt(); close(); };
  return (
    <Sheet open={canInstall && !closed && (isAsked || !answered)} title="Instala ContruControl" onClose={close}>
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
