'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lastSync } from '@/lib/offline/records';
import type { SyncState } from '@/lib/offline/sync';
import { Badge, type Tone } from '../ui/badge';
import type { IconName } from '../ui/icon';
import { useOffline } from './sync';

const waits: { tone: Tone; icon: IconName; label: string } = { tone: 'warning', icon: 'warning', label: 'Revisa tus registros' };
const shown: Record<SyncState, typeof waits> = {
  syncing: { tone: 'info', icon: 'sync', label: 'Sincronizando' }, synced: { tone: 'success', icon: 'check', label: 'Sincronizado' }, offline: { tone: 'neutral', icon: 'cloud', label: 'Sin conexión' },
  signed_out: waits, other_account: waits, outdated: waits, revoked: waits,
};

/** How the sync goes, in the header of a desktop. It leads to what is missing. */
export function SyncStatus() {
  const { store, state } = useOffline();
  const [at, setAt] = useState<string>();
  useEffect(() => {
    let isCurrent = true;
    if (store && state === 'synced') lastSync(store).then((moment) => { if (isCurrent) setAt(moment); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state]);
  if (!state) return null;
  const { tone, icon, label } = shown[state];
  const time = state === 'synced' && at ? ` ${new Date(at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}` : '';
  return <Link href="/pendientes" prefetch={false}><Badge tone={tone} icon={icon}>{label}{time}</Badge></Link>;
}
