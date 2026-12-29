import { useEffect, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { type LogOf, readLog, type ShownLog } from '@/lib/offline/daily-logs';

/** A log as this phone knows it. It reads it again each time that the sync advances. */
export function useLog(log: LogOf | undefined): ShownLog | undefined {
  const { store, state } = useOffline();
  const of = log && JSON.stringify(log);
  const [read, setRead] = useState<{ of: string; shown: ShownLog }>();
  useEffect(() => {
    let isCurrent = true;
    if (store && of) readLog(store, JSON.parse(of) as LogOf).then((shown) => { if (isCurrent) setRead({ of, shown }); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, of]);
  return read && read.of === of ? read.shown : undefined;
}
