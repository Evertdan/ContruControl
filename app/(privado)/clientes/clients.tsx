'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { ExportList } from '@/components/files/export-list';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { formatPhone } from '@/core/shared/contact';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { type Client, ClientForm } from './client-form';
import { Filters, noFilter } from './filters';

type Listed = Client & Record<'active_projects' | 'suspended_projects' | 'contract_cents' | 'balance_cents', number>;
type Totals = Record<'count' | 'contract_cents' | 'balance_cents', number>;

const money = (cents: number) => formatMxn(BigInt(cents));
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
const works = ({ active_projects: active, suspended_projects: suspended }: Listed) =>
  [active > 0 && `${active} ${active === 1 ? 'activa' : 'activas'}`, suspended > 0 && `${suspended} ${suspended === 1 ? 'suspendida' : 'suspendidas'}`].filter(Boolean).join(', ') || 'Sin obra';

export function Clients() {
  const { organization } = useMember();
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [filter, setFilter] = useState(noFilter);
  const isFiltered = Boolean(q || filter.balance || filter.projects || filter.archived);
  const { status, rows, totals, reload, next } = useList<Listed, Totals>('/api/clients', { q, ...filter });
  const [isAdding, setIsAdding] = useState(false);
  const [notice, setNotice] = useState<string>();
  const canWrite = Boolean(permissions['client.write'][organization.role]);
  const add = canWrite && <Link className="cc-btn cc-btn--primary" href="/clientes/nuevo"><Icon name="add" />Agregar cliente</Link>;
  const people = totals && (totals.count === 1 ? '1 cliente' : `${totals.count} clientes`);
  const exporting = rows && rows.length > 0 && <ExportList type="clients" title="Clientes" filters={{ q, ...filter }} all={isFiltered ? {} : undefined} summary={totals && `${people}, ${money(totals.balance_cents)} por cobrar.`} />;
  return (
    <Screen title="Clientes" subtitle={people} needs="client.read" action={<>{exporting}{canWrite && <Button onClick={() => { setNotice(undefined); setIsAdding(true); }}><Icon name="add" />Nuevo cliente</Button>}</>}>
      {notice && <Alert tone="success">{notice}</Alert>}
      <div className="cc-row cc-row--search">
        <TextField label="Buscar por nombre, contacto, teléfono o correo" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        <Filters filter={filter} onChange={setFilter} />
        {exporting && <div className="cc-only-phone">{exporting}</div>}
      </div>
      {status === undefined && <LoadingList label="Cargando tus clientes" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus clientes" onRetry={reload} />}
      {rows?.length === 0 && (isFiltered ? <Message title="Ningún cliente coincide" detail="Prueba con otra búsqueda o cambia los filtros." /> : <Message title="Aún no tienes clientes" detail="Agrega el primero para cotizarle y llevar sus obras." />)}
      {rows && rows.length > 0 && (
        <>
          <div className="cc-only-phone">
            <ul className="cc-links" aria-label="Clientes">
              {rows.map((one) => (
                <li key={one.id}>
                  <Link href={`/clientes/${one.id}`}>
                    <span className="cc-avatar" aria-hidden="true">{initials(one.name)}</span>
                    <span><strong>{one.name}</strong><span className="cc-note cc-block">{works(one)} · {formatPhone(one.phone)}</span></span>
                    <strong>{money(one.balance_cents)}</strong>
                    <Icon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
            <p className="cc-note">El importe es lo que te deben hoy.</p>
          </div>
          <div className="cc-only-desktop">
            <section className="cc-card">
              <DataTable
                caption="Directorio" rows={rows} rowKey={(one) => one.id} empty={null}
                columns={[
                  { key: 'name', header: 'Cliente', total: 'Total', cell: (one) => <><Link href={`/clientes/${one.id}`}>{one.name}</Link><span className="cc-note cc-block">{one.contact_name}</span></> },
                  { key: 'phone', header: 'Teléfono', cell: (one) => formatPhone(one.phone) },
                  { key: 'works', header: 'Obras', cell: works },
                  { key: 'contract', header: 'Contratado sin IVA', numeric: true, total: money(totals!.contract_cents), cell: (one) => money(one.contract_cents) },
                  { key: 'balance', header: 'Por cobrar', numeric: true, total: money(totals!.balance_cents), cell: (one) => money(one.balance_cents) },
                ]}
              />
            </section>
          </div>
          <LoadMore {...next} />
        </>
      )}
      <div className="cc-only-phone">{add}</div>
      {isAdding && (
        <Sheet open side title="Nuevo cliente" onClose={() => setIsAdding(false)}>
          <ClientForm id="client" onDone={({ name }) => { setIsAdding(false); setNotice(`Registramos a ${name}.`); reload(); }} actions={(busy) => (
            <div className="cc-row">
              <Button variant="secondary" onClick={() => setIsAdding(false)}>Cancelar</Button>
              <Button type="submit" busy={busy}>Guardar</Button>
            </div>
          )} />
        </Sheet>
      )}
    </Screen>
  );
}
