'use client';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { ImportConcepts } from '@/components/import-concepts';
import { useList, useSettled } from '@/components/use-list';
import { formatDay, todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { CatalogTabs } from '../catalog-tabs';
import { type Concept, ConceptForm } from './concept-form';

const money = (cents: number) => formatMxn(BigInt(cents));
const dayOf = (instant: string) => formatDay(todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date(instant)));

export function Catalog() {
  const { organization } = useMember();
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [isArchived, setIsArchived] = useState(false);
  const { status, rows, reload, next } = useList<Concept>('/api/concepts', { q, archived: isArchived ? 'true' : '' });
  const [open, setOpen] = useState<Concept | 'new' | 'import'>();
  const [notice, setNotice] = useState<string>();
  const canWrite = Boolean(permissions['concept.write'][organization.role]);
  const show = (one: Concept | 'new' | 'import') => { setNotice(undefined); setOpen(one); };
  const name = (one: Concept) => (canWrite ? <button type="button" className="cc-link" onClick={() => show(one)}>{one.name}</button> : one.name);
  const importing = canWrite && <Button variant="secondary" onClick={() => show('import')}><Icon name="upload" />Importar Excel</Button>;
  return (
    <Screen title="Catálogo" subtitle="Conceptos con precio de costo, sin utilidad" back="/cotizaciones" needs="concept.read" footer={canWrite && <Button onClick={() => show('new')}><Icon name="add" />Agregar concepto</Button>} action={<>{importing}{canWrite && <Button onClick={() => show('new')}><Icon name="add" />Nuevo concepto</Button>}</>}>
      <CatalogTabs />
      <div className="cc-only-phone">{importing}</div>
      {notice && <Alert tone="success">{notice}</Alert>}
      <TextField label="Buscar concepto o partida" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <label className="cc-check"><input type="checkbox" checked={isArchived} onChange={(event) => setIsArchived(event.target.checked)} />Ver los archivados</label>
      {status === undefined && <LoadingList label="Cargando tu catálogo" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tu catálogo" onRetry={reload} />}
      {rows?.length === 0 && (q ? <Message title="Ningún concepto coincide" detail="Prueba con otro nombre o partida." /> : isArchived ? <Message title="No hay conceptos archivados" detail="Los que archives aparecerán aquí." /> : <Message title="Tu catálogo está vacío" detail="Agrega lo que más cotizas, con su costo." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone" aria-label="Conceptos">
            {rows.map((one) => {
              const row = <><span>{one.name}<span className="cc-note cc-block">{one.category} · {one.unit}</span></span><strong>{money(one.cost_cents)}</strong></>;
              return <li key={one.id}>{canWrite ? <button type="button" onClick={() => show(one)}>{row}<Icon name="chevron" /></button> : <div className="cc-member">{row}</div>}</li>;
            })}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Conceptos" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'name', header: 'Concepto', cell: name },
                { key: 'category', header: 'Partida', cell: (one) => one.category },
                { key: 'unit', header: 'Unidad', cell: (one) => one.unit },
                { key: 'cost', header: 'Costo', numeric: true, cell: (one) => money(one.cost_cents) },
                { key: 'updated', header: 'Actualizado', cell: (one) => dayOf(one.updated_at) },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
      <p className="cc-note">Cambiar un precio no altera las cotizaciones ya enviadas.</p>
      {open === 'import' && <ImportConcepts url="/api/concepts/import" title="Importar catálogo" columns="concepto, partida, unidad y costo" template="/plantillas/conceptos.csv" onClose={() => { setOpen(undefined); reload(); }} onDone={(text) => { setOpen(undefined); setNotice(text); reload(); }} />}
      {open && open !== 'import' && (
        <ConceptForm
          concept={open === 'new' ? undefined : open} categories={[...new Set(rows?.map(({ category }) => category))]}
          onClose={() => setOpen(undefined)} onReload={() => { setOpen(undefined); reload(); }} onDone={(text) => { setOpen(undefined); setNotice(text); reload(); }}
        />
      )}
    </Screen>
  );
}
