'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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

/** What this supplier sells and how each price moved. Nothing new is added to an archived one. */
export function Prices({ supplierId, isArchived }: { supplierId: string; isArchived: boolean }) {
  const { organization: { role } } = useMember();
  const { status, rows, reload, next } = useList<Product & Move>('/api/products', { supplier_id: supplierId });
  const [open, setOpen] = useState<'add' | 'update'>();
  const [notice, setNotice] = useState('');
  const canWrite = !isArchived && permissions['product.write'][role];
  const done = (text: string) => { setOpen(undefined); setNotice(text); reload(); };
  return (
    <section className="cc-section" aria-labelledby="prices">
      <h2 id="prices">Precios</h2>
      <div aria-live="polite">{notice && <Alert tone="success">{notice}</Alert>}</div>
      {status === undefined && !rows && <LoadingList label="Cargando los precios" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar los precios" onRetry={reload} />}
      {rows && (
        <DataTable
          caption="Precios del proveedor" rows={rows} rowKey={(one) => one.id} empty={<p className="cc-note">Aún no guardas sus precios.</p>}
          columns={[
            { key: 'name', header: 'Producto', cell: (one) => <><Link href={`/proveedores/producto/${one.id}`}>{one.name}</Link>{one.material_id && <Link className="cc-block" href={`/proveedores/comparar?material=${one.material_id}`} aria-label={`Comparar precios de ${one.name}`}>Comparar precios</Link>}</> },
            { key: 'unit', header: 'Unidad', cell: (one) => one.unit },
            { key: 'price', header: 'Precio', numeric: true, cell: (one) => money(one.current_price_cents) },
            { key: 'change', header: 'Cambio', cell: (one) => moved(one.change_cents) },
            { key: 'day', header: 'Actualizado', cell: (one) => formatDay(one.priced_on) },
          ]}
        />
      )}
      {rows && <LoadMore {...next} />}
      {canWrite && rows && (
        <div className="cc-row">
          {rows.length > 0 && <Button variant="secondary" onClick={() => setOpen('update')}>Actualizar precios</Button>}
          <Button variant="secondary" onClick={() => setOpen('add')}>Agregar producto</Button>
        </div>
      )}
      {open === 'add' && <Sheet open title="Agregar producto" onClose={() => setOpen(undefined)}><ProductForm supplierId={supplierId} onDone={() => done('Guardamos el producto.')} /></Sheet>}
      {open === 'update' && rows && <UpdatePrices products={rows} onClose={() => setOpen(undefined)} onDone={(count) => done(count === 0 ? 'Los precios siguen igual.' : count === 1 ? 'Actualizamos 1 precio.' : `Actualizamos ${count} precios.`)} />}
    </section>
  );
}
