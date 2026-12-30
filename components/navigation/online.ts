import { useSyncExternalStore } from 'react';

function watch(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** If the device has a network. With one, the server may still not answer. */
export const useOnline = (): boolean => useSyncExternalStore(watch, () => navigator.onLine, () => true);
