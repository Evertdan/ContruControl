'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { lastSync } from '@/lib/offline/records';
import { momentName } from './describe';
import { useOffline } from './sync';

function subscribe(look: () => void) {
  window.addEventListener('online', look);
  window.addEventListener('offline', look);
  return () => { window.removeEventListener('online', look); window.removeEventListener('offline', look); };
}

/** When the data in this phone was brought from the server. `onlyWithoutSignal` for a screen that reads it with a signal too. */
export function BroughtAt({ onlyWithoutSignal }: { onlyWithoutSignal?: boolean }) {
  const { store, state } = useOffline();
  const isOnline = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const [at, setAt] = useState<string>();
  useEffect(() => {
    let isCurrent = true;
    if (store) lastSync(store).then((moment) => { if (isCurrent) setAt(moment); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state]);
  // The phone may think it has a signal and not reach the server.
  if (!at || (onlyWithoutSignal && isOnline && state !== 'offline')) return null;
  return <p className="cc-note">Actualizado {momentName(at, new Date())}</p>;
}
