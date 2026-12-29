'use client';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Progress } from '@/components/ui/progress';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatDay, todayIn } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';

type Props = { id: string; name: string; note: string; withCollected: boolean };

/** What the client will see. Each part is asked for only if this person can read it. */
export function Preview({ id, name, note, withCollected }: Props) {
  const { organization: { role } } = useMember();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  return (
    <section className="cc-card cc-section" aria-label="Vista previa del reporte">
      <div className="cc-split">
        <div>{permissions['organization.read'][role] && <Logo />}</div>
        <span className="cc-note">{formatDay(today)}</span>
      </div>
      <h2>Avance de {name}</h2>
      {permissions['project.read_costs'][role] && <Bars id={id} withCollected={withCollected} />}
      {permissions['daily_log.read'][role] && <Latest id={id} />}
      {note && <p className="cc-quote__notes">{note}</p>}
    </section>
  );
}

function Logo() {
  const logo = useLoad<{ logo_file_id: string | null }>('/api/settings/organization').data?.logo_file_id;
  // eslint-disable-next-line @next/next/no-img-element -- a private file, whose address ends
  return logo ? <img className="cc-quote__logo" src={`/api/files/${logo}`} alt="Logo de la empresa" /> : null;
}

function Bars({ id, withCollected }: { id: string; withCollected: boolean }) {
  const { status, data, reload } = useLoad<{ physical_progress: string | null; financial_progress: string }>(`/api/projects/${id}/summary`);
  if (status === undefined) return <LoadingList label="Cargando el avance" />;
  if (!data) return <LoadProblem status={status} title="No pudimos cargar el avance" onRetry={reload} />;
  return (
    <>
      {data.physical_progress !== null && <Progress label="Ejecutado" tone="done" value={data.physical_progress} />}
      {withCollected && <Progress label="Cobrado" tone="collected" value={data.financial_progress} />}
    </>
  );
}

function Latest({ id }: { id: string }) {
  const photos = useLoad<{ data: { id: string }[] }>(`/api/projects/${id}/photos?limit=2`).data?.data;
  if (!photos?.length) return null;
  return (
    <ul className="cc-photos cc-photos--large">
      {photos.map((one, place) => (
        // eslint-disable-next-line @next/next/no-img-element -- a private file, already small
        <li key={one.id}><img src={`/api/files/${one.id}?size=thumbnail`} alt={`Foto de avance ${place + 1}`} /></li>
      ))}
    </ul>
  );
}
