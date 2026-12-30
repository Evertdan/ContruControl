'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { ProjectTabs } from '../project-tabs';
import { useProjectHeader } from '../use-project-header';
import { type Photo, PhotoDetail } from './photo-detail';
import { UploadPhotos } from './upload-photos';

type Category = { id: string; name: string };
const noFilter = { budget_category_id: '', from: '', to: '' };

/** Every photo of a project: those of its logs and those added straight here. */
export function Gallery({ id }: { id: string }) {
  const { name, place, changeStatus, change } = useProjectHeader(id);
  const [filter, setFilter] = useState(noFilter);
  const [open, setOpen] = useState<Photo>();
  const [isUploading, setIsUploading] = useState(false);
  const [saved, setSaved] = useState(0);
  const { status, rows, first, reload, next } = useList<Photo, undefined, { categories: Category[] }>(`/api/projects/${id}/photos`, filter);
  // The lines stay while another filter loads.
  const [categories, setCategories] = useState<Category[]>([]);
  if (first && first.categories !== categories) setCategories(first.categories);
  const isFiltered = Object.values(filter).some(Boolean);
  const days = [...new Set(rows?.map(({ day }) => day))];
  // Only when it is the whole gallery: without a filter, and with nothing left to load.
  const count = !isFiltered && !next.isLeft && rows && rows.length > 0 && (rows.length === 1 ? '1 foto' : `${rows.length} fotos`);
  const pill = (value: string, label: string) => <button key={value} type="button" className="cc-pill" aria-pressed={value === filter.budget_category_id} onClick={() => setFilter({ ...filter, budget_category_id: value })}>{label}</button>;
  return (
    <Screen title="Fotos" subtitle={[name, place, count].filter(Boolean).join(' · ')} back={`/proyectos/${id}`} needs="daily_log.read" footer={<Button onClick={() => setIsUploading(true)}>Subir fotos</Button>} action={<>{changeStatus}<Button onClick={() => setIsUploading(true)}><Icon name="upload" />Subir fotos</Button></>}>
      <ProjectTabs id={id} />
      {change}
      {saved > 0 && <Alert tone="info" action={<Button variant="tertiary" onClick={() => { setSaved(0); reload(); }}>Actualizar</Button>}>{saved === 1 ? '1 foto guardada en este dispositivo. Aparecerá aquí cuando se suba.' : `${saved} fotos guardadas en este dispositivo. Aparecerán aquí cuando se suban.`}</Alert>}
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
      {isUploading && <UploadPhotos projectId={id} categories={categories} onClose={() => setIsUploading(false)} onSaved={(count) => { setSaved(saved + count); setIsUploading(false); }} />}
      {open && <PhotoDetail photo={open} onClose={() => setOpen(undefined)} />}
    </Screen>
  );
}
