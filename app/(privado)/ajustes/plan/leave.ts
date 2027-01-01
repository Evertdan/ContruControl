'use client';
import { useEffect, useState } from 'react';

const place = 'cc_paying';
/** Whether this tab went to the page of the provider and has not been told how it ended. */
export function wentToPay(): boolean {
  try { return sessionStorage.getItem(place) !== null; } catch { return false; }
}
export function forgetPaying(): void {
  try { sessionStorage.removeItem(place); } catch { /* nothing was saved */ }
}

/** Goes to the page of the provider. Nothing can be pressed again while it opens. */
export function useLeave() {
  const [isLeaving, setIsLeaving] = useState(false);
  useEffect(() => {
    // The browser can bring this page back as it was: what it says may be old.
    const onReturn = ({ persisted }: PageTransitionEvent) => { if (persisted) window.location.reload(); };
    window.addEventListener('pageshow', onReturn);
    return () => window.removeEventListener('pageshow', onReturn);
  }, []);
  function leave(url: string) {
    setIsLeaving(true);
    try { sessionStorage.setItem(place, 'yes'); } catch { /* only the notice of coming back is lost */ }
    window.location.assign(url);
  }
  return { isLeaving, leave };
}
