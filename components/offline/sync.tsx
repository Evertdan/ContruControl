'use client';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { listRecords } from '@/lib/offline/records';
import { LocalStore } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import { useMember } from '../navigation/member';

type Offline = { store?: LocalStore; state?: SyncState };
const Context = createContext<Offline>({});
/** The base of this person on this phone and how its sync goes. Without a base, the app still works with a signal. */
export const useOffline = () => useContext(Context);

/** Sends what is waiting and downloads what changed while the app is open. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const { userId, organization: { id: organizationId } } = useMember();
  const [offline, setOffline] = useState<Offline>({});
  useEffect(() => {
    let isCurrent = true;
    let end = () => {};
    LocalStore.open({ userId, organizationId }).then((store) => {
      if (!isCurrent) return store.close();
      setOffline({ store });
      const sync = startSync(store, (state) => {
        setOffline({ store, state });
        // It already erased what this person had here.
        if (state === 'revoked') window.location.replace('/empresas');
      });
      end = () => { sync.stop(); store.close(); };
    }, () => { /* a browser without a local base */ });
    return () => { isCurrent = false; end(); };
  }, [userId, organizationId]);
  return <Context value={offline}>{children}</Context>;
}

/** What this phone downloaded of a type. Nothing until it is read, or if no type is asked. */
export function useRecords<Row>(type: string | undefined): Row[] | undefined {
  const { store, state } = useOffline();
  const [read, setRead] = useState<{ type: string; rows: Row[] }>();
  useEffect(() => {
    let isCurrent = true;
    if (type && store) listRecords<Row>(store, type).then((rows) => { if (isCurrent) setRead({ type, rows }); }, () => {});
    return () => { isCurrent = false; };
  }, [type, store, state]);
  return read && read.type === type ? read.rows : undefined;
}
