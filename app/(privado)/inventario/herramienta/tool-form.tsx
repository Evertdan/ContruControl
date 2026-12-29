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
export function ToolForm({ tool, onDone, onReload }: { tool?: Tool; onDone: (id: string) => void; onReload?: () => void }) {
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
    const id = tool?.id ?? newId;
    if (await (tool ? send('PATCH', `/api/assets/${id}`, { ...body, version: tool.version }) : send('POST', '/api/assets', { ...body, id, location_id, responsible_employee_id: responsible_employee_id || null }))) {
      setIsSaved(true);
      // The photo is of a piece that already exists. If it fails, saving again only sends what is missing.
      if (photo) {
        const { id: fileId, name: fileName, type, bytes, ...taken } = photo;
        if (!(await upload(fileId, new File([bytes], fileName, { type }), { asset_id: id, ...taken }))) return;
      }
      onDone(id);
    }
  }
  const { fields = {} } = problem ?? {};
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Nombre" name="name" maxLength={200} defaultValue={tool?.name ?? ''} error={fields.name} />
      <TextField label="Número de serie (opcional)" name="serial_number" maxLength={100} autoComplete="off" defaultValue={tool?.serial_number ?? ''} error={fields.serial_number} />
      <TextField label="Valor" name="value" inputMode="decimal" autoComplete="off" defaultValue={tool?.value_cents === undefined ? '' : (tool.value_cents / 100).toFixed(2)} error={wrong ?? fields.value_cents} />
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
      <Button type="submit" busy={busy || isUploading}>{tool ? 'Guardar cambios' : 'Guardar herramienta'}</Button>
    </form>
  );
}
