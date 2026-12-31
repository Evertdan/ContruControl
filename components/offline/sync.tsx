'use client';
import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useState } from 'react';
import { listOwnExpenses, type OwnExpense } from '@/lib/offline/expenses';
import { listRecords } from '@/lib/offline/records';
import { LocalStore } from '@/lib/offline/store';
import { startSync, type SyncState } from '@/lib/offline/sync';
import { recall } from '../navigation/remembered';
import { useMember } from '../navigation/member';

type Offline = { store?: LocalStore; state?: SyncState; /** This browser cannot keep anything. */ isUnavailable?: boolean; /** Sends what was just captured. */ syncNow: () => void };
const Context = createContext<Offline>({ syncNow: () => {} });
/** The base of this person on this phone and how its sync goes. Without a base, the app still works with a signal. */
export const useOffline = () => useContext(Context);

/** Sends what is waiting and downloads what changed while the app is open. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const { userId, organization: { id: organizationId }, isOffline, reload } = useMember();
  const [offline, setOffline] = useState<Offline>({ syncNow: () => {} });
  useEffect(() => {
    let isCurrent = true;
    let end = () => {};
    LocalStore.open({ userId, organizationId }).then((store) => {
      if (!isCurrent) return store.close();
      let syncNow = () => {};
      setOffline({ store, syncNow });
      const sync = startSync(store, (state) => {
        setOffline({ store, state, syncNow });
        // It already erased what this person had here. If nobody is remembered, the person closed the session, maybe in another tab.
        if (state === 'revoked') window.location.replace(recall() ? '/empresas' : '/entrar');
      });
      syncNow = sync.now;
      end = () => { sync.stop(); store.close(); };
    }, () => { if (isCurrent) setOffline({ isUnavailable: true, syncNow: () => {} }); });
    return () => { isCurrent = false; end(); };
  }, [userId, organizationId]);
  // The server answers again although the device never lost its network, so the browser said nothing.
  useEffect(() => { if (offline.state === 'synced' && isOffline) reload(); }, [offline.state, isOffline, reload]);
  return <Context value={offline}>{children}</Context>;
}

/** While it still downloads, nothing yet does not mean that there is nothing. */
const isSettled = (state: SyncState | undefined) => state !== undefined && state !== 'syncing';

/** Reads from the base of the phone, again each time that the sync advances. `what` names the reading: another one starts empty. */
function useStored<Row>(what: string | undefined, read: (store: LocalStore) => Promise<Row[]>): Row[] | undefined {
  const { store, state } = useOffline();
  const [last, setLast] = useState<{ what: string; rows: Row[]; /** It was read after a download at least once. */ isComplete: boolean }>();
  const look = useEffectEvent(read);
  useEffect(() => {
    let isCurrent = true;
    if (what && store) look(store).then((rows) => { if (isCurrent) setLast((before) => ({ what, rows, isComplete: isSettled(state) || (before?.what === what && before.isComplete) })); }, () => {});
    return () => { isCurrent = false; };
  }, [what, store, state]);
  if (!last || last.what !== what) return undefined;
  // It was read before the download ended: the next reading, which is on its way, may find something.
  return last.rows.length === 0 && !last.isComplete && isSettled(state) ? undefined : last.rows;
}

/** What this phone downloaded of a type. Nothing until it is read, or if no type is asked. */
export const useRecords = <Row,>(type: string | undefined): Row[] | undefined => useStored(type, (store) => listRecords<Row>(store, type!));

/** The expenses of this person, also the ones that wait in this phone. */
export const useOwnExpenses = (): OwnExpense[] | undefined => useStored('own-expenses', listOwnExpenses);
