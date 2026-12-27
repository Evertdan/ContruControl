'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { SelectField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { formatDay, todayIn } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';

type Event = { id: string; at: string; author_id: string; author: string | null; entity_type: string; entity_id: string; project_id: string | null; summary: string };
type Person = { user_id: string | null; name: string | null; email: string };
/** The records with a screen of their own. Each module adds its own. */
const places: Record<string, string> = { quote: '/cotizaciones', client: '/clientes' };

/** Who did what, the latest first. The server only sends what this person can open. */
export function Activity({ who: asked }: { who: string }) {
  const { userId, organization } = useMember();
  const seesTeam = Boolean(permissions['organization.read'][organization.role]);
  const [who, setWho] = useState(asked);
  const [work, setWork] = useState('');
  const { status, rows, reload, next } = useList<Event>('/api/audit', { user_id: who, project_id: work });
  const works = useList<{ id: string; name: string }>('/api/projects', { limit: '100' });
  const team = useLoad<{ items: Person[] }>(seesTeam ? '/api/settings/team' : '/api/me');
  const [timezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const clock = new Intl.DateTimeFormat('es-MX', { timeZone: timezone, hour: 'numeric', minute: '2-digit' });
  const today = todayIn(timezone, new Date());
  const people = ((seesTeam && team.data?.items) || []).filter((one) => one.user_id && one.user_id !== userId);
  const days = new Map<string, Event[]>();
  for (const one of rows ?? []) {
    const day = todayIn(timezone, new Date(one.at));
    days.set(day, [...(days.get(day) ?? []), one]);
  }
  const nameOf = (id: string | null) => works.rows?.find((one) => one.id === id)?.name;
  return (
    <Screen title="Actividad" subtitle="Quién hizo qué" back="/ajustes">
      <div className="cc-row">
        <SelectField label="Persona" value={who} onChange={(event) => setWho(event.target.value)}>
          <option value="">Todas</option>
          <option value={userId}>Solo yo</option>
          {people.map((one) => <option key={one.user_id} value={one.user_id!}>{one.name ?? one.email}</option>)}
          {who && who !== userId && !people.some((one) => one.user_id === who) && <option value={who}>Persona elegida</option>}
        </SelectField>
        <SelectField label="Obra" value={work} onChange={(event) => setWork(event.target.value)}>
          <option value="">Todas</option>
          {works.rows?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      </div>
      {works.next.isLeft && <LoadMore {...works.next} />}
      {status === undefined && <LoadingList label="Cargando la actividad" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar la actividad" onRetry={reload} />}
      {rows?.length === 0 && (who || work ? <Message title="No hay actividad con estos filtros" detail="Elige otra persona u obra." /> : <Message title="Aún no hay actividad" detail="Aquí verás quién crea, cambia, envía o cancela algo." />)}
      {[...days].map(([day, events]) => (
        <section key={day} className="cc-card cc-list" aria-label={formatDay(day)}>
          <h2>{day === today ? 'Hoy' : formatDay(day)}</h2>
          <ul className="cc-links">
            {events.map((one) => {
              const place = places[one.entity_type];
              const text = (
                <span><strong>{one.summary}</strong><span className="cc-note cc-block">{[one.author ?? 'Alguien del equipo', nameOf(one.project_id), clock.format(new Date(one.at))].filter(Boolean).join(' · ')}</span></span>
              );
              return <li key={one.id}>{place ? <Link href={`${place}/${one.entity_id}`}>{text}<Icon name="chevron" /></Link> : <div className="cc-member">{text}</div>}</li>;
            })}
          </ul>
        </section>
      ))}
      {rows && rows.length > 0 && <LoadMore {...next} />}
    </Screen>
  );
}
