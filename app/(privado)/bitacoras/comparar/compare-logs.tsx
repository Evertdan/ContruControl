'use client';
import { useEffect, useState } from 'react';
import { ChooseSide, type Side } from '@/components/offline/choose-side';
import { useOffline, useRecords } from '@/components/offline/sync';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useAskedId } from '@/components/use-asked-id';
import { Button } from '@/components/ui/button';
import { LoadingList, Message } from '@/components/ui/states';
import { changedBy, type Entry, type Weather, weathers } from '@/core/daily-logs/domain/daily-log';
import { formatDay } from '@/core/shared/dates';
import { compareLogs, decideLog, type LogDifference } from '@/lib/offline/daily-logs';
import { listQueue } from '@/lib/offline/queue';
import { entryDetail } from '../entry-names';

type Clash = { project_id: string; log_date: string; differences: LogDifference[] };
type Value = LogDifference['mine'];

function sideOf(key: string, value: Value, who: string): Side {
  if (value === null) return { label: 'Quitarlo', who };
  if (typeof value === 'object') return { label: value.description, detail: entryDetail(value), who };
  return { label: key === 'weather' ? weathers[value as Weather] : String(value), who };
}
const titleOf = ({ key, theirs }: LogDifference) => (key === 'weather' ? 'Clima' : key === 'workers_present' ? 'Personas en obra' : (theirs as Entry).description);

/** The same data of a log that two people changed. The entries of each one stay without asking. */
export function CompareLogs() {
  const id = useAskedId();
  const { store, state, isUnavailable } = useOffline();
  const { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone } = useMember().organization;
  const [now] = useState(() => new Date());
  const projects = useRecords<{ id: string; name: string }>('project') ?? [];
  const [found, setFound] = useState<{ id: string; clash?: Clash }>();
  useEffect(() => {
    if (!store || id === undefined) return;
    let isCurrent = true;
    listQueue(store).then((queue) => {
      const { project_id, log_date } = queue.find((one) => one.id === id)!.payload as unknown as Clash;
      if (isCurrent) setFound({ id, clash: { project_id, log_date, differences: compareLogs(queue, id) } });
    }).catch(() => { if (isCurrent) setFound({ id }); });
    return () => { isCurrent = false; };
  }, [store, state, id]);
  const clash = found?.id === id ? found?.clash : undefined;
  const isMissing = isUnavailable || (found?.id === id && !clash);
  const project = projects.find((one) => one.id === clash?.project_id)?.name;
  return (
    <Screen title="Comparar bitácoras" subtitle={clash && [formatDay(clash.log_date), project].filter(Boolean).join(' · ')} back="/pendientes" needs="daily_log.create" footer={clash && <Button type="submit" form="compare">Guardar decisión</Button>}>
      {isMissing ? <Message title="Esta bitácora ya no espera una decisión" detail="Puede que ya se haya resuelto o descartado." />
        : !clash || !id ? <LoadingList label="Buscando las dos versiones" />
        : (
          <ChooseSide
            key={id} form="compare" intro="Alguien más cambió los mismos datos que tú. Elige cuál vale para cada diferencia." question="¿Cuál se queda?" missing="Elige cuál vale para cada diferencia."
            differences={clash.differences.map((one) => ({ key: one.key, title: titleOf(one), mine: sideOf(one.key, one.mine, 'Tú'), theirs: sideOf(one.key, one.theirs, changedBy(one.author, { now, timezone })) }))}
            decide={(base, choices) => decideLog(base, id, choices)}
          >
            {clash.differences.length === 0 && <strong>Las dos versiones coinciden</strong>}
            <p className="cc-note">Lo demás que escribió cada persona se conserva.</p>
          </ChooseSide>
        )}
    </Screen>
  );
}
