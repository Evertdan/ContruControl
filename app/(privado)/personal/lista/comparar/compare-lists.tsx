'use client';
import { useEffect, useState } from 'react';
import { ChooseSide } from '@/components/offline/choose-side';
import { momentName } from '@/components/offline/describe';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Screen } from '@/components/navigation/screen';
import { useAskedId } from '@/components/use-asked-id';
import { Button } from '@/components/ui/button';
import { LoadingList, Message } from '@/components/ui/states';
import { type Entry, holidays } from '@/core/people/domain/attendance';
import { formatDay } from '@/core/shared/dates';
import { compareLists, decideList } from '@/lib/offline/attendance';
import { listQueue } from '@/lib/offline/queue';

type Clash = ReturnType<typeof compareLists> & { project_id: string; date: string };
const names = { '1': 'Completo', '0.5': 'Medio día', '0': 'Falta' } as const;

/** What changes between the two, besides the day itself. */
function detailOf(entry: Entry, categories: { id: string; name: string }[]): string {
  const category = categories.find(({ id }) => id === entry.budget_category_id)?.name;
  return [Number(entry.overtime_hours) > 0 && `${entry.overtime_hours} h extra`, entry.budget_category_id && (category ?? 'Otra partida')].filter(Boolean).join(' · ');
}

/** The same day in two lists: this person chooses one for each difference. */
export function CompareLists() {
  const id = useAskedId();
  const { store, state, isUnavailable } = useOffline();
  const projects = useRecords<{ id: string; name: string }>('project') ?? [];
  const [found, setFound] = useState<{ id: string; clash?: Clash }>();
  useEffect(() => {
    if (!store || id === undefined) return;
    let isCurrent = true;
    listQueue(store).then((queue) => {
      const { project_id, date } = queue.find((one) => one.id === id)!.payload as unknown as Clash;
      if (isCurrent) setFound({ id, clash: { ...compareLists(queue, id), project_id, date } });
    }).catch(() => { if (isCurrent) setFound({ id }); });
    return () => { isCurrent = false; };
  }, [store, state, id]);
  const clash = found?.id === id ? found?.clash : undefined;
  const isMissing = isUnavailable || (found?.id === id && !clash);
  const project = projects.find((one) => one.id === clash?.project_id)?.name;
  return (
    <Screen title="Comparar listas" subtitle={clash && [formatDay(clash.date), project].filter(Boolean).join(' · ')} back="/pendientes" needs="attendance.write" footer={clash && <Button type="submit" form="compare">Guardar decisión</Button>}>
      {isMissing ? <Message title="Estas listas ya no esperan una decisión" detail="Puede que ya se haya resuelto o descartado." />
        : !clash || !id ? <LoadingList label="Buscando las dos listas" />
        : <Decision key={id} id={id} clash={clash} />}
    </Screen>
  );
}

function Decision({ id, clash: { project_id, differences, equal, mine_at } }: { id: string; clash: Clash }) {
  const categories = useRecords<{ id: string; categories: { id: string; name: string }[] }>('budget')?.find((one) => one.id === project_id)?.categories ?? [];
  const [now] = useState(() => new Date());
  const others = [...new Set(differences.map(({ author }) => author?.name ?? 'otra persona'))].join(' y ');
  const side = (entry: Entry, who: string) => ({ label: (entry.is_holiday ? holidays : names)[entry.day_fraction], detail: detailOf(entry, categories), who });
  return (
    <ChooseSide
      form="compare" intro={`Tú y ${others} pasaron lista el mismo día. Elige cuál vale para cada diferencia.`} question="¿Cómo asistió?" note="La única diferencia entre las dos listas." missing="Elige cuál vale para cada persona."
      differences={differences.map((one) => ({ key: one.employee_id, title: one.name, mine: side(one.mine, `Tú · ${momentName(mine_at, now)}`), theirs: side(one.theirs, one.author ? `${one.author.name ?? 'Otra persona'} · ${momentName(one.author.at, now)}` : 'Otra persona') }))}
      decide={(store, choices) => decideList(store, id, choices)}
    >
      {equal > 0 && <strong>{differences.length === 0 ? 'Las dos listas coinciden' : equal === 1 ? 'La otra persona coincide' : `Las otras ${equal} personas coinciden`}</strong>}
      <p className="cc-note">Queda registro de ambas listas y de quién decidió.</p>
    </ChooseSide>
  );
}
