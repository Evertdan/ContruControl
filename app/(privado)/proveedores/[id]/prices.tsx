'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { type Move, moved, type Product } from '../product';
import { ProductForm } from '../product-form';
import { UpdatePrices } from './update-prices';

/** «Subió $10.00 el 20 ene»: the year is only said when it is not this one. */
const movedOn = ({ change_cents, priced_on }: Move) => (change_cents ? `${moved(change_cents)} el ${formatDay(priced_on).replace(` ${new Date().getFullYear()}`, '')}` : moved(change_cents));

/** What this supplier sells and how each price moved. Nothing new is added to an archived one. */
export function Prices({ supplierId, isArchived }: { supplierId: string; isArchived: boolean }) {
  const { organization: { role } } = useMember();
  const { status, rows, reload, next } = useList<Product & Move>('/api/products', { supplier_id: supplierId });
  const [open, setOpen] = useState<'add' | 'update'>();
  const [notice, setNotice] = useState('');
  const canWrite = !isArchived && permissions['product.write'][role];
  const done = (text: string) => { setOpen(undefined); setNotice(text); reload(); };
  const actions = canWrite && rows && (
    <div className="cc-row">
      {rows.length > 0 && <Button variant="secondary" onClick={() => setOpen('update')}>Actualizar precios</Button>}
      <Button variant="secondary" onClick={() => setOpen('add')}>Agregar producto</Button>
    </div>
  );
  return (
    <section className="cc-card cc-list cc-work" aria-labelledby="prices">
      <div className="cc-split cc-list__head"><h2 id="prices">Precios</h2>{actions && <div className="cc-only-desktop">{actions}</div>}</div>
      <div aria-live="polite">{notice && <Alert tone="success">{notice}</Alert>}</div>
      {status === undefined && !rows && <LoadingList label="Cargando los precios" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los precios" onRetry={reload} />}
      {rows?.length === 0 && <p className="cc-note cc-list__empty">Aún no guardas sus precios.</p>}
      {rows && rows.length > 0 && (
        <div className="cc-only-phone">
          <ul className="cc-links">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/proveedores/producto/${one.id}`} prefetch={false}>
                  <span className="cc-list__icon cc-tone--neutral"><Icon name="box" size={24} /></span>
                  <span className="cc-breaks"><strong>{one.name}, {one.unit}</strong><span className="cc-note">{movedOn(one)}</span></span>
                  <strong>{money(one.current_price_cents)}</strong>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="cc-only-desktop"><DataTable
          caption="Precios del proveedor" rows={rows} rowKey={(one) => one.id} empty={null}
          columns={[
            { key: 'name', header: 'Material', cell: (one) => <><Link className="cc-breaks" href={`/proveedores/producto/${one.id}`}>{one.name}</Link>{one.material_id && <Link className="cc-block" href={`/proveedores/comparar?material=${one.material_id}`} aria-label={`Comparar precios de ${one.name}`}>Comparar precios</Link>}</> },
            { key: 'unit', header: 'Unidad', cell: (one) => one.unit },
            { key: 'price', header: 'Precio', numeric: true, cell: (one) => money(one.current_price_cents) },
            { key: 'change', header: 'Cambio', cell: (one) => moved(one.change_cents) },
            { key: 'day', header: 'Actualizado', cell: (one) => formatDay(one.priced_on) },
          ]}
        /></div>
      )}
      {rows && <LoadMore {...next} />}
      {actions && <div className="cc-only-phone cc-list__action">{actions}</div>}
      {open === 'add' && <Sheet open title="Agregar producto" onClose={() => setOpen(undefined)}><ProductForm supplierId={supplierId} onDone={() => done('Guardamos el producto.')} /></Sheet>}
      {open === 'update' && rows && <UpdatePrices products={rows} onClose={() => setOpen(undefined)} onDone={(count) => done(count === 0 ? 'Los precios siguen igual.' : count === 1 ? 'Actualizamos 1 precio.' : `Actualizamos ${count} precios.`)} />}
    </section>
  );
}
