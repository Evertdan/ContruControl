'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { useAskedId } from '@/components/use-asked-id';
import { approvalNotice } from '@/core/finance/domain/expense-draft';
import { amountsOf, checkOrder, type FormDraft, type LineDraft, orderOf } from '@/core/orders/domain/order-draft';
import { todayIn } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import { captureOrder, type OrderDraft } from '@/lib/offline/orders';

export type Supplier = { id: string; name: string; archived_at: string | null };
export type Product = { id: string; supplier_id: string; name: string; unit: string; current_price_cents: number; archived_at: string | null };
export type Place = { id: string; name: string; project_id: string | null; archived_at: string | null };
type Company = { tax_rate: string; auto_approve_limit_cents: number; manager_approve_limit_cents: number };
type Category = { id: string; name: string };
const written = (cents: number) => (cents / 100).toFixed(2);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es-MX');

type Props = { draft: OrderDraft | undefined; suppliers: Supplier[]; products: Product[]; places: Place[]; onSaved: (saved: { operation: string; id: string; isToSend: boolean }) => void };
export function OrderForm({ draft, suppliers, products, places, onSaved }: Props) {
  const { organization: { role, limits } } = useMember();
  const { store, syncNow } = useOffline();
  const [company] = useRecords<Company>('company') ?? [];
  const budgets = useRecords<{ id: string; categories: Category[] }>('budget');
  const projects = useRecords<{ id: string; status: string }>('project');
  const [linkedProject, linkedPlace, linkedSupplier, linkedProduct] = [useAskedId('obra'), useAskedId('lugar'), useAskedId('proveedor'), useAskedId('producto')];
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [form, setForm] = useState<FormDraft>(() => {
    // What it was opened to order, if that supplier still sells it.
    const asked = products.filter((one) => one.id === linkedProduct && one.supplier_id === linkedSupplier && !one.archived_at).map((one) => ({ id: crypto.randomUUID(), product_id: one.id, quantity: '', unit_price_cents: undefined, budget_category_id: null }));
    return {
      supplier_id: draft?.supplier_id ?? linkedSupplier ?? '', location_id: draft?.location_id ?? places.find(({ id: place, project_id }) => place === linkedPlace || (project_id && project_id === linkedProject))?.id ?? '', required_date: draft?.required_date ?? '', notes: draft?.notes ?? '',
      lines: (draft?.items ?? asked).map((one) => {
        const product = products.find((other) => other.id === one.product_id);
        return { id: one.id, product_id: one.product_id, name: product?.name ?? 'Material', unit: product?.unit ?? '', quantity: one.quantity, price: written(one.unit_price_cents ?? product?.current_price_cents ?? 0), budget_category_id: one.budget_category_id ?? '' };
      }),
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hasFailed, setHasFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const projectId = places.find((one) => one.id === form.location_id)?.project_id;
  const categories = budgets?.find((one) => one.id === projectId)?.categories ?? [];
  const change = (part: Partial<FormDraft>) => { setForm((one) => ({ ...one, ...part })); setErrors({}); };
  const changeLine = (line: LineDraft) => change({ lines: form.lines.map((one) => (one.id === line.id ? line : one)) });
  const taxRate = company?.tax_rate ?? '0.16';
  const amounts = amountsOf(form.lines, taxRate);
  const notice = amounts.total > 0n && approvalNotice({ role, total: Number(amounts.total), before: 0, hasProject: Boolean(projectId), limits: company ?? limits });
  // Nobody orders for a project that is stopped. The place that a draft already has stays in sight.
  const open = places.filter((one) => one.id === form.location_id || (!one.archived_at && (!one.project_id || projects?.find((other) => other.id === one.project_id)?.status === 'active'))).sort(byName);
  const sold = products.filter((one) => one.supplier_id === form.supplier_id && !one.archived_at && !form.lines.some(({ product_id }) => product_id === one.id)).sort(byName);

  function add(productId: string) {
    const product = sold.find((one) => one.id === productId);
    // What is ordered together is usually for the same part of the work.
    if (product) change({ lines: [...form.lines, { id: crypto.randomUUID(), product_id: product.id, name: product.name, unit: product.unit, quantity: '', price: written(product.current_price_cents), budget_category_id: form.lines.at(-1)?.budget_category_id ?? (categories.length === 1 ? categories[0]!.id : '') }] });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !store) return;
    const isToSend = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value !== 'draft';
    const wrong = checkOrder(form, { isForProject: Boolean(projectId), isDraft: !isToSend });
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    setBusy(true);
    setHasFailed(false);
    try {
      const operation = await captureOrder(store, orderOf(id, form));
      syncNow();
      onSaved({ operation, id, isToSend });
    } catch {
      setHasFailed(true);
      setBusy(false);
    }
  }
  return (
    <form method="post" className="cc-form" onSubmit={submit} noValidate>
      {hasFailed && <Alert tone="error">No pudimos guardar el pedido en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      {Object.keys(errors).length > 0 && <Alert tone="error">Revisa lo que falta para guardar el pedido.</Alert>}
      <SelectField label="Proveedor" value={form.supplier_id} disabled={form.lines.length > 0} hint={form.lines.length > 0 ? 'Para cambiarlo, quita primero los materiales.' : undefined} error={errors.supplier_id} onChange={(event) => change({ supplier_id: event.target.value })}>
        <option value="">Elige un proveedor</option>
        {suppliers.filter((one) => !one.archived_at || one.id === form.supplier_id).sort(byName).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
      </SelectField>
      <div className="cc-pair">
        <SelectField label="Para" value={form.location_id} error={errors.location_id} onChange={(event) => change({ location_id: event.target.value, lines: form.lines.map((one) => ({ ...one, budget_category_id: '' })) })}>
          <option value="">Elige una obra o bodega</option>
          {open.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        <TextField label="Se necesita (opcional)" type="date" min={today} value={form.required_date} onChange={(event) => change({ required_date: event.target.value })} />
      </div>
      <h2>Materiales</h2>
      {form.lines.map((line, place) => <Material key={line.id} line={line} errors={errors} categories={projectId ? categories : undefined} amount={amounts.each[place]!} onChange={changeLine} onRemove={() => change({ lines: form.lines.filter((one) => one.id !== line.id) })} />)}
      {form.supplier_id && (sold.length > 0
        ? <SelectField label="Agregar material" value="" error={errors.lines} onChange={(event) => add(event.target.value)}><option value="">Elige un material</option>{sold.map((one) => <option key={one.id} value={one.id}>{one.name}, {one.unit} · {formatMxn(BigInt(one.current_price_cents))}</option>)}</SelectField>
        : <p className="cc-note">{form.lines.length > 0 ? 'Ya agregaste todo lo que tienes de este proveedor.' : 'Este proveedor aún no tiene productos con precio.'}</p>)}
      {!form.supplier_id && <p className="cc-note">Elige un proveedor para ver sus materiales.</p>}
      <TextAreaField label="Nota para el proveedor (opcional)" rows={2} maxLength={500} value={form.notes} onChange={(event) => change({ notes: event.target.value })} />
      {form.lines.length > 0 && (
        <section className="cc-card" aria-label="Total">
          <dl className="cc-facts">
            <div><dt>Subtotal</dt><dd>{formatMxn(amounts.subtotal)}</dd></div>
            <div><dt>IVA {toPercent(taxRate)}%</dt><dd>{formatMxn(amounts.tax)}</dd></div>
            <div className="cc-facts__total"><dt>Total</dt><dd>{formatMxn(amounts.total)}</dd></div>
          </dl>
        </section>
      )}
      {amounts.total > 0n && <p className="cc-note">{notice || (role === 'admin' ? 'Como Admin, queda autorizado al crearlo.' : 'Queda autorizado al crearlo si, con lo que ya pediste hoy, no pasas tu límite.')}</p>}
      <div className="cc-row">
        <Button type="submit" variant="secondary" value="draft" busy={busy}>Guardar borrador</Button>
        <Button type="submit" value="send" busy={busy}>Crear pedido</Button>
      </div>
    </form>
  );
}

type MaterialProps = { line: LineDraft; errors: Record<string, string>; /** Only for a project. */ categories: Category[] | undefined; amount: bigint; onChange: (line: LineDraft) => void; onRemove: () => void };
function Material({ line, errors, categories, amount, onChange, onRemove }: MaterialProps) {
  return (
    <section className="cc-card cc-section" aria-label={line.name}>
      <div className="cc-split"><h3>{line.name}</h3><Button variant="tertiary" aria-label={`Quitar ${line.name}`} onClick={onRemove}>Quitar</Button></div>
      <div className="cc-pair">
        <TextField label={line.unit ? `Cantidad, ${line.unit}` : 'Cantidad'} inputMode="decimal" autoComplete="off" value={line.quantity} error={errors[`quantity.${line.id}`]} onChange={(event) => onChange({ ...line, quantity: event.target.value })} />
        <TextField label="Precio sin IVA" inputMode="decimal" autoComplete="off" value={line.price} error={errors[`price.${line.id}`]} onChange={(event) => onChange({ ...line, price: event.target.value })} />
      </div>
      {categories && (
        <SelectField label="Partida" value={line.budget_category_id} error={errors[`category.${line.id}`]} hint={categories.length === 0 ? 'Esta obra aún no tiene partidas en su presupuesto.' : undefined} onChange={(event) => onChange({ ...line, budget_category_id: event.target.value })}>
          <option value="">Elige una partida</option>
          {categories.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
      <p>Importe <strong>{formatMxn(amount)}</strong></p>
    </section>
  );
}
