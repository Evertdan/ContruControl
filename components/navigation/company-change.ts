'use client';
import { useEffect } from 'react';

const key = 'cc.company';

/** Opens the start with a full load, so nothing of the previous company stays in memory, and tells the other tabs. */
export function openCompany(id: string): void {
  // Without storage only this tab changes; the others get the new company from the server on their next request.
  try { localStorage.setItem(key, `${id} ${Date.now()}`); } catch {}
  window.location.replace('/inicio');
}

/** Another tab changed the company of the session: what this one shows is of the previous one. */
export function useCompanyChange(): void {
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === key) window.location.replace('/inicio'); };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
}
