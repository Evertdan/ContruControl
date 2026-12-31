'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import type { Product } from './product';

type Material = { id: string; name: string; unit: string };
type Props = { supplierId: string; product?: Product; onDone: () => void; onReload?: () => void };

/** What a supplier sells. Tied to a material, its price is compared with the ones of others. */
export function ProductForm({ supplierId, product, onDone, onReload }: Props) {
  const { busy, problem, send } = useSend();
  const [newId] = useState(() => crypto.randomUUID());
  const materials = useLoad<{ data: Material[] }>('/api/materials?limit=100');
  const [materialId, setMaterialId] = useState(product?.material_id ?? '');
  const [unit, setUnit] = useState(product?.unit ?? '');
  const found = materials.data?.data ?? [];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { price, is_fuel, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const body = { ...written, unit, material_id: materialId || null, is_fuel: is_fuel === 'on' };
    const saved = product ? await send('PATCH', `/api/products/${product.id}`, { ...body, version: product.version }) : await send('POST', '/api/products', { ...body, id: newId, supplier_id: supplierId, price_cents: centsOf(price!) ?? 0 });
    if (saved) onDone();
  }
  return (
    <form method="post" className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Producto" name="name" defaultValue={product?.name ?? ''} error={problem?.fields.name} />
      <SelectField label="Material (opcional)" value={materialId} error={problem?.fields.material_id} hint={materials.status !== undefined && !materials.data ? 'No pudimos cargar tus materiales.' : 'Para comparar su precio con el de otros proveedores.'} onChange={({ target }) => {
        setMaterialId(target.value);
        const chosen = found.find(({ id }) => id === target.value);
        if (chosen) setUnit(chosen.unit);
      }}>
        <option value="">Sin material</option>
        {materialId && !found.some(({ id }) => id === materialId) && <option value={materialId}>El que ya tiene</option>}
        {found.map(({ id, name, unit: measure }) => <option key={id} value={id}>{name}, {measure}</option>)}
      </SelectField>
      <TextField label="Unidad" hint="Por ejemplo: bulto, m³ o pza." maxLength={20} value={unit} error={problem?.fields.unit} onChange={(event) => setUnit(event.target.value)} />
      {!product && <TextField label="Precio" name="price" inputMode="decimal" hint="Sin flete." error={problem?.fields.price_cents} />}
      <TextField label="Categoría (opcional)" name="category" defaultValue={product?.category ?? ''} error={problem?.fields.category} />
      <label className="cc-check"><input type="checkbox" name="is_fuel" defaultChecked={product?.is_fuel ?? false} /><span>Es combustible<span className="cc-note cc-block">Si se paga en efectivo, su IVA no se recupera</span></span></label>
      <Button type="submit" busy={busy}>{product ? 'Guardar cambios' : 'Guardar producto'}</Button>
    </form>
  );
}
