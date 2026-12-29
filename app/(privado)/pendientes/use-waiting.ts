'use client';
import { useCallback, useEffect, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { listWaiting, type Pending, type Waiting } from '@/lib/offline/pending';

/** What waits in this phone, and what left it since the screen was opened. While it syncs, it looks again each second. */
export function useWaiting() {
  const { store, state } = useOffline();
  const [seen, setSeen] = useState<Waiting & { sent: Pending[] }>();
  /** What the person discarded did not arrive anywhere. */
  const read = useCallback(async (isDiscarded = false) => {
    if (!store) return;
    const now = await listWaiting(store);
    setSeen((before) => {
      const left = isDiscarded ? [] : (before?.items ?? []).filter(({ id, problem }) => !problem && !now.items.some((one) => one.id === id));
      return { ...now, sent: [...(before?.sent ?? []), ...left] };
    });
  }, [store]);
  useEffect(() => {
    const look = () => void read().catch(() => {});
    look();
    const timer = state === 'syncing' ? setInterval(look, 1000) : undefined;
    return () => clearInterval(timer);
  }, [read, state]);
  return { waiting: seen, read };
}
