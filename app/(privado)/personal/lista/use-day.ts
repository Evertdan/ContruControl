import { useEffect, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { mondayOf } from '@/core/people/domain/labor';
import { addDays } from '@/core/shared/dates';
import { type KnownHours, type Line, readHours, readList } from '@/lib/offline/attendance';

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

/** What this phone knows of the week of a day, in every project. Nothing until it is read. */
export function useWeek(date: string): KnownHours[] {
  const { store, state } = useOffline();
  const [read, setRead] = useState<{ of: string; hours: KnownHours[] }>();
  useEffect(() => {
    let isCurrent = true;
    const monday = mondayOf(date);
    if (store) readHours(store, monday, addDays(monday, 6)).then((hours) => { if (isCurrent) setRead({ of: date, hours }); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, date]);
  return read?.of === date ? read.hours : [];
}
