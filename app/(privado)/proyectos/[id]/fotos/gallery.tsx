'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { ProjectTabs } from '../project-tabs';
import { type Photo, PhotoDetail } from './photo-detail';

type Category = { id: string; name: string };
const noFilter = { budget_category_id: '', from: '', to: '' };

/** Every photo of a project: those of its logs and those added straight here. */
export function Gallery({ id }: { id: string }) {
  const project = useLoad<{ name: string }>(`/api/projects/${id}`).data;
  const [filter, setFilter] = useState(noFilter);
  const [open, setOpen] = useState<Photo>();
  const { status, rows, first, reload, next } = useList<Photo, undefined, { categories: Category[] }>(`/api/projects/${id}/photos`, filter);
  // The lines stay while another filter loads.
  const [categories, setCategories] = useState<Category[]>([]);
  if (first && first.categories !== categories) setCategories(first.categories);
  const isFiltered = Object.values(filter).some(Boolean);
  const days = [...new Set(rows?.map(({ day }) => day))];
  const pill = (value: string, label: string) => <button key={value} type="button" className="cc-pill" aria-pressed={value === filter.budget_category_id} onClick={() => setFilter({ ...filter, budget_category_id: value })}>{label}</button>;
  return (
    <Screen title="Fotos" subtitle={project?.name} back={`/proyectos/${id}`} needs="daily_log.read">
      <ProjectTabs id={id} />
      {categories.length > 0 && <div className="cc-pills" role="group" aria-label="Partida">{pill('', 'Todas')}{categories.map((one) => pill(one.id, one.name))}</div>}
      <div className="cc-pair">
        <TextField label="Desde" type="date" value={filter.from} max={filter.to || undefined} onChange={(event) => setFilter({ ...filter, from: event.target.value })} />
        <TextField label="Hasta" type="date" value={filter.to} min={filter.from || undefined} onChange={(event) => setFilter({ ...filter, to: event.target.value })} />
      </div>
      {status === undefined && <LoadingList label="Cargando las fotos" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las fotos" onRetry={reload} />}
      {rows?.length === 0 && (isFiltered ? <Message title="Ninguna foto coincide" detail="Prueba con otra partida u otras fechas." /> : <Message title="Esta obra aún no tiene fotos" detail="Aquí aparecen las de sus bitácoras y las que subas a la obra." />)}
      {days.map((day) => (
        <section key={day} className="cc-section" aria-labelledby={`day-${day}`}>
          <h2 id={`day-${day}`}>{formatDay(day)}</h2>
          <ul className="cc-photos cc-photos--large">
            {rows!.filter((one) => one.day === day).map((one) => (
              <li key={one.id}>
                <button type="button" onClick={() => setOpen(one)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
                  <img src={`/api/files/${one.id}?size=thumbnail`} alt="" loading="lazy" />
                  <span>{one.description ?? 'Foto sin descripción'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <LoadMore {...next} />
      {open && <PhotoDetail photo={open} onClose={() => setOpen(undefined)} />}
    </Screen>
  );
}
