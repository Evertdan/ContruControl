'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../../finanzas/movement-status';
import type { Product } from '../../product';
import { ProductForm } from '../../product-form';
import { History, type Price } from './history';

type Detail = Product & { prices: Price[] };

/** What a supplier sells: its price today and all the ones it had. */
export function ProductDetail({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const { status, data: product, reload } = useLoad<Detail>(`/api/products/${id}`);
  const { busy, problem, send, forget } = useSend();
  const [open, setOpen] = useState<'edit' | 'archive'>();
  const canEdit = permissions['product.update'][role];
  async function archive(action: 'archive' | 'unarchive') {
    const saved = await send('POST', `/api/products/${id}/${action}`);
    setOpen(undefined);
    if (saved) reload();
  }
  return (
    <Screen title={product?.name ?? 'Producto'} subtitle={product && `Por ${product.unit}`} back={product ? `/proveedores/${product.supplier_id}` : '/proveedores'} needs="product.read">
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && !product && <LoadingList label="Cargando el producto" />}
      {status === 404 && <Message title="No encontramos este producto" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !product && <LoadProblem status={status} title="No pudimos cargar el producto" onRetry={reload} />}
      {product && (
        <>
          {product.archived_at && <Alert tone="info" action={canEdit && <Button variant="tertiary" busy={busy} onClick={() => void archive('unarchive')}>Restaurar</Button>}>Este producto está archivado: ya no se puede pedir.</Alert>}
          <section className="cc-card" aria-label="Precio de hoy">
            <p><strong className="cc-amount">{money(product.current_price_cents)}</strong></p>
            <p className="cc-note">Sin flete</p>
            {product.is_fuel && <p className="cc-note">Es combustible: si se paga en efectivo, su IVA no se recupera.</p>}
            {product.material_id && !product.archived_at && <Link href={`/proveedores/comparar?material=${product.material_id}`}>Comparar con otros proveedores</Link>}
          </section>
          <History title="Historial de precios" prices={product.prices} />
          {canEdit && !product.archived_at && (
            <div className="cc-row">
              <Button variant="secondary" onClick={() => setOpen('edit')}>Editar producto</Button>
              <Button variant="tertiary" onClick={() => { forget(); setOpen('archive'); }}>Archivar</Button>
            </div>
          )}
          {open === 'edit' && <Sheet open title="Editar producto" onClose={() => setOpen(undefined)}><ProductForm key={product.version} supplierId={product.supplier_id} product={product} onReload={reload} onDone={() => { setOpen(undefined); reload(); }} /></Sheet>}
          <ConfirmDialog open={open === 'archive'} title="Archivar producto" confirm="Archivar" busy={busy} onConfirm={() => void archive('archive')} onClose={() => { if (!busy) setOpen(undefined); }}>
            <p>{product.name} ya no aparece para pedirlo. Los pedidos que lo tienen no cambian, y puedes restaurarlo.</p>
          </ConfirmDialog>
        </>
      )}
    </Screen>
  );
}
