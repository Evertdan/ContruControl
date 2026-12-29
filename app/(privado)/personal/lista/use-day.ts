import { useEffect, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { type Line, readList } from '@/lib/offline/attendance';
import { listWaiting } from '@/lib/offline/pending';

/** The list of a project and day in this phone. It reads it again each time that the sync advances. */
export function useDay(projectId: string, date: string): Line[] | undefined {
  const { store, state } = useOffline();
  const [read, setRead] = useState<{ of: string; lines: Line[] }>();
  const of = `${projectId}:${date}`;
  useEffect(() => {
    let isCurrent = true;
    if (store && projectId && date) readList(store, { projectId, date }).then((lines) => { if (isCurrent) setRead({ of, lines }); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, projectId, date, of]);
  return read?.of === of ? read.lines : undefined;
}

export type Sent = { state: 'waiting' | 'arrived' | 'refused' | 'conflict'; problem?: string };
/** What happened with a list that this phone saved. */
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
