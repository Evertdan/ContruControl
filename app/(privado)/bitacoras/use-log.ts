import { useEffect, useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { readClosing } from '@/lib/offline/close-log';
import { type LogOf, readLog, type ShownLog } from '@/lib/offline/daily-logs';

export type KnownLog = ShownLog & Awaited<ReturnType<typeof readClosing>>;
/** A log as this phone knows it. It reads it again each time that the sync advances, or when `turn` changes. */
export function useLog(log: LogOf | undefined, turn = 0): KnownLog | undefined {
  const { store, state } = useOffline();
  const of = log && JSON.stringify(log);
  const [read, setRead] = useState<{ of: string; shown: KnownLog }>();
  useEffect(() => {
    let isCurrent = true;
    const asked = of && (JSON.parse(of) as LogOf);
    if (store && asked) Promise.all([readLog(store, asked), readClosing(store, asked)]).then(([log, closing]) => ({ ...log, ...closing })).then((shown) => { if (isCurrent) setRead({ of, shown }); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state, of, turn]);
  return read && read.of === of ? read.shown : undefined;
}
