'use client';

import { useEffect } from 'react';

/** Prepares the phone to open the app without a signal. Without support, the app works the same with one. */
export function OpenOffline() {
  useEffect(() => {
    navigator.serviceWorker?.register(`/sw.js?v=${encodeURIComponent(process.env.APP_VERSION ?? 'local')}`).catch(() => {});
  }, []);
  return null;
}
