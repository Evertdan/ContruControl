'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { momentName } from '@/components/offline/describe';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Screen } from '@/components/navigation/screen';
import { useAskedId } from '@/components/use-asked-id';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, Message } from '@/components/ui/states';
import type { Entry } from '@/core/people/domain/attendance';
import { formatDay } from '@/core/shared/dates';
import { compareLists, decideList, type Difference } from '@/lib/offline/attendance';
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
  const router = useRouter();
  const { store, syncNow } = useOffline();
  const categories = useRecords<{ id: string; categories: { id: string; name: string }[] }>('budget')?.find((one) => one.id === project_id)?.categories ?? [];
  const [choices, setChoices] = useState<Record<string, 'mine' | 'theirs'>>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => new Date());
  const others = [...new Set(differences.map(({ author }) => author?.name ?? 'otra persona'))].join(' y ');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (differences.some(({ employee_id }) => !choices[employee_id])) return setFailure('Elige cuál vale para cada persona.');
    setBusy(true);
    try {
      await decideList(store!, id, choices);
      syncNow();
      router.replace('/pendientes');
    } catch {
      setFailure('No pudimos guardar tu decisión en este dispositivo. Intenta de nuevo.');
      setBusy(false);
    }
  }
  const option = ({ employee_id }: Difference, side: 'mine' | 'theirs', entry: Entry, who: string) => {
    const detail = detailOf(entry, categories);
    return (
      <label className="cc-choice">
        <input type="radio" name={employee_id} checked={choices[employee_id] === side} onChange={() => { setFailure(undefined); setChoices((all) => ({ ...all, [employee_id]: side })); }} />
        <span><strong>{names[entry.day_fraction]}</strong>{detail && <span className="cc-block">{detail}</span>}<span className="cc-note cc-block">{who}</span></span>
      </label>
    );
  };
  return (
    <form id="compare" className="cc-form" onSubmit={submit} noValidate>
      {differences.length > 0 && <Alert tone="warning">Tú y {others} pasaron lista el mismo día. Elige cuál vale para cada diferencia.</Alert>}
      {failure && <Alert tone="error">{failure}</Alert>}
      {differences.map((one) => (
        <section key={one.employee_id} className="cc-card">
          <h2>{one.name}</h2>
          {differences.length === 1 && <p className="cc-note">La única diferencia entre las dos listas.</p>}
          <fieldset className="cc-choices">
            <legend>¿Cómo asistió?</legend>
            <div className="cc-options">
              {option(one, 'mine', one.mine, `Tú · ${momentName(mine_at, now)}`)}
              {option(one, 'theirs', one.theirs, `${one.author?.name ?? 'Otra persona'}${one.author ? ` · ${momentName(one.author.at, now)}` : ''}`)}
            </div>
          </fieldset>
        </section>
      ))}
      <section className="cc-card">
        {equal > 0 && <strong>{differences.length === 0 ? 'Las dos listas coinciden' : equal === 1 ? 'La otra persona coincide' : `Las otras ${equal} personas coinciden`}</strong>}
        <p className="cc-note">Queda registro de ambas listas y de quién decidió.</p>
      </section>
      <Button type="submit" busy={busy} className="cc-desktop-action">Guardar decisión</Button>
    </form>
  );
}
