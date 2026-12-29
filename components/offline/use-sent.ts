import { useEffect, useState } from 'react';
import { listWaiting } from '@/lib/offline/pending';
import { useOffline } from './sync';

export type Sent = { state: 'waiting' | 'arrived' | 'refused' | 'conflict'; problem?: string };
/** What happened with a capture that this phone saved. */
export function useSent(id: string): Sent {
  const { store, state } = useOffline();
  const [sent, setSent] = useState<Sent>({ state: 'waiting' });
  useEffect(() => {
    let isCurrent = true;
    if (store) listWaiting(store).then(({ items }) => {
      const one = items.find((item) => item.id === id);
      const now = !one ? 'arrived' : one.operation?.state === 'conflict' ? 'conflict' : one.problem ? 'refused' : 'waiting';
      if (isCurrent) setSent({ state: now, problem: one?.problem });
    }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, id]);
  return sent;
}
