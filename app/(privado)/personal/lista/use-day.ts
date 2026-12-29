import { useEffect, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { type Line, readList } from '@/lib/offline/attendance';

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
