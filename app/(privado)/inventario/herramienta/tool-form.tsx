'use client';
import { type FormEvent, useState } from 'react';
import Link from 'next/link';
import { PickPhotos } from '@/components/files/pick-photos';
import { useUpload } from '@/components/files/use-upload';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import type { Prepared } from '@/lib/offline/photos';
import { useOwnPlaces } from '../own-places';
import type { Tool } from './tool';

type Employee = { id: string; name: string };
/** Who can answer for a piece. */
export function ResponsibleField({ defaultValue = '', error }: { defaultValue?: string; error?: string | undefined }) {
  const people = useLoad<{ data: Employee[] }>('/api/employees?limit=100').data?.data;
  return (
    <SelectField key={people ? 'ready' : 'waiting'} label="Responsable" name="responsible_employee_id" defaultValue={defaultValue} error={error}>
      <option value="">Sin asignar</option>
      {defaultValue && !people?.some(({ id }) => id === defaultValue) && <option value={defaultValue}>Quien la tiene ahora</option>}
      {people?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </SelectField>
  );
}

/** The data of a piece. Where it is and who has it are only asked at the start: later they are moves, with their history. */
export function ToolForm({ tool, formId, onBusy, onDone, onReload }: { tool?: Tool; /** A phone then saves it from the bar at the bottom. */ formId?: string; /** Says when it starts and stops saving, for that button. */ onBusy?: (isBusy: boolean) => void; onDone: (id: string) => void; onReload?: () => void }) {
  const { busy, problem, send } = useSend();
  const [newId] = useState(() => crypto.randomUUID());
  const places = useOwnPlaces();
  const [wrong, setWrong] = useState<string>();
  const { isUploading, uploadProblem, upload } = useUpload();
  /** It keeps its id between tries, so it is saved once. */
  const [photo, setPhoto] = useState<Prepared & { id: string }>();
  const [isSaved, setIsSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || isUploading) return;
    const { name, serial_number, value, location_id, responsible_employee_id } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const value_cents = centsOf(value ?? '');
    setWrong(value_cents === undefined ? 'Escribe el valor con números.' : undefined);
    if (value_cents === undefined) return;
    const body = { name, serial_number, value_cents };
    onBusy?.(true);
    const isDone = await save(tool ? { ...body, version: tool.version } : { ...body, id: newId, location_id, responsible_employee_id: responsible_employee_id || null });
    onBusy?.(false);
    if (isDone) onDone(tool?.id ?? newId);
  }
  /** The photo is of a piece that already exists. If it fails, saving again only sends what is missing. */
  async function save(body: object) {
    if (!(await (tool ? send('PATCH', `/api/assets/${tool.id}`, body) : send('POST', '/api/assets', body)))) return false;
    setIsSaved(true);
    if (!photo) return true;
    const { id: fileId, name: fileName, type, bytes, ...taken } = photo;
    return upload(fileId, new File([bytes], fileName, { type }), { asset_id: tool?.id ?? newId, ...taken });
  }
  const { fields = {} } = problem ?? {};
  return (
    <form id={formId} className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Nombre" name="name" maxLength={200} defaultValue={tool?.name ?? ''} error={fields.name} />
      <div className="cc-pair cc-pair--short cc-pair--top">
        <TextField label="Número de serie" name="serial_number" maxLength={100} autoComplete="off" defaultValue={tool?.serial_number ?? ''} error={fields.serial_number} />
        <TextField label="Valor" name="value" inputMode="decimal" autoComplete="off" defaultValue={tool?.value_cents === undefined ? '' : (tool.value_cents / 100).toFixed(2)} error={wrong ?? fields.value_cents} />
      </div>
      {!tool && (
        <>
          <SelectField label="Está en" name="location_id" defaultValue="" error={fields.location_id}>
            <option value="">Elige una</option>
            {places.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
          <ResponsibleField error={fields.responsible_employee_id} />
          <PickPhotos most={1} files={photo ? [photo] : []} disabled={busy || isUploading} onChange={([one]) => setPhoto(one && { ...one, id: crypto.randomUUID() })} />
          {uploadProblem && <Alert tone="error" action={isSaved && <Link href={`/inventario/herramienta/${newId}`}>Ver la herramienta sin foto</Link>}>{uploadProblem}</Alert>}
        </>
      )}
      <Button type="submit" busy={busy || isUploading} className={formId ? 'cc-desktop-action' : ''}>{tool ? 'Guardar cambios' : 'Guardar herramienta'}</Button>
    </form>
  );
}
