'use client';
import { useToday } from '@/components/navigation/today';
import { type FormEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMember } from '@/components/navigation/member';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { DataTable } from '@/components/ui/table';
import { useAskedId } from '@/components/use-asked-id';
import { approvalNotice } from '@/core/finance/domain/expense-draft';
import { amountsOf, checkOrder, type FormDraft, type LineDraft, orderOf } from '@/core/orders/domain/order-draft';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import { captureOrder, type OrderDraft } from '@/lib/offline/orders';

export type Supplier = { id: string; name: string; archived_at: string | null };
export type Product = { id: string; supplier_id: string; name: string; unit: string; current_price_cents: number; /** What this phone kept from before does not have it. */ priced_on?: string | null; archived_at: string | null };
export type Place = { id: string; name: string; project_id: string | null; archived_at: string | null };
type Company = { tax_rate: string; auto_approve_limit_cents: number; manager_approve_limit_cents: number };
type Category = { id: string; name: string };
const written = (cents: number) => (cents / 100).toFixed(2);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es-MX');

type Props = { draft: OrderDraft | undefined; suppliers: Supplier[]; products: Product[]; places: Place[]; slots: { footer: HTMLElement | null; action: HTMLElement | null }; onSaved: (saved: { operation: string; id: string; isToSend: boolean }) => void };
export function OrderForm({ draft, suppliers, products, places, slots, onSaved }: Props) {
  const { organization: { role, limits } } = useMember();
  const { store, syncNow } = useOffline();
  const [company] = useRecords<Company>('company') ?? [];
  const budgets = useRecords<{ id: string; categories: Category[] }>('budget');
  const projects = useRecords<{ id: string; status: string }>('project');
  const [linkedProject, linkedPlace, linkedSupplier, linkedProduct] = [useAskedId('obra'), useAskedId('lugar'), useAskedId('proveedor'), useAskedId('producto')];
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  const today = useToday();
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
  const [isAdding, setIsAdding] = useState(false);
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

  const supplier = suppliers.find((one) => one.id === form.supplier_id);
  // What is ordered together is usually for the same part of the work.
  const usualCategory = form.lines.at(-1)?.budget_category_id ?? (categories.length === 1 ? categories[0]!.id : '');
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
  const save = (isDraft: boolean, className?: string) => <Button type="submit" form="order" variant={isDraft ? 'secondary' : 'primary'} className={className} value={isDraft ? 'draft' : 'send'} busy={busy}>{!isDraft && <Icon name="check" />}{isDraft ? 'Guardar borrador' : 'Crear pedido'}</Button>;
  return (
    <>
      <form id="order" method="post" className="cc-form cc-purchase" onSubmit={submit} noValidate>
        {hasFailed && <Alert tone="error">No pudimos guardar el pedido en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
        {Object.keys(errors).length > 0 && <Alert tone="error">Revisa lo que falta para guardar el pedido.</Alert>}
        <div className="cc-section">
          <section className="cc-card cc-section cc-purchase__data" aria-label="Datos">
            <h2 className="cc-view__wide">Datos</h2>
            <div className="cc-purchase__fields">
              <SelectField label="Proveedor" value={form.supplier_id} disabled={form.lines.length > 0} hint={form.lines.length > 0 ? 'Para cambiarlo, quita primero los materiales.' : undefined} error={errors.supplier_id} onChange={(event) => change({ supplier_id: event.target.value })}>
                <option value="">Elige un proveedor</option>
                {suppliers.filter((one) => !one.archived_at || one.id === form.supplier_id).sort(byName).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
              </SelectField>
              <SelectField label="Para" value={form.location_id} error={errors.location_id} onChange={(event) => change({ location_id: event.target.value, lines: form.lines.map((one) => ({ ...one, budget_category_id: '' })) })}>
                <option value="">Elige una obra o bodega</option>
                {open.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
              </SelectField>
              <TextField label="Se necesita" type="date" min={today} value={form.required_date} onChange={(event) => change({ required_date: event.target.value })} />
            </div>
          </section>
          <section className="cc-card cc-purchase__materials" aria-label="Materiales">
            <h2 className="cc-view__wide">Materiales</h2>
            <div className="cc-purchase__lines">
              <Materials lines={form.lines} errors={errors} categories={projectId ? categories : undefined} amounts={amounts.each} onChange={changeLine} onRemove={(line) => change({ lines: form.lines.filter((one) => one.id !== line.id) })} />
              {!form.supplier_id ? <p className="cc-note">Elige un proveedor para ver sus materiales.</p>
                : sold.length === 0 && <p className="cc-note">{form.lines.length > 0 ? 'Ya agregaste todo lo que tienes de este proveedor.' : 'Este proveedor aún no tiene productos con precio.'}</p>}
              {errors.lines && <p className="cc-field__error" role="alert">{errors.lines}</p>}
            </div>
            {sold.length > 0 && form.supplier_id && <Button variant="secondary" onClick={() => setIsAdding(true)}><Icon name="add" />Agregar material</Button>}
          </section>
          <div className="cc-card cc-purchase__note cc-unlabeled">
            <h2 className="cc-view__wide" aria-hidden="true">Nota para el proveedor</h2>
            <TextAreaField label="Nota para el proveedor" rows={2} maxLength={500} value={form.notes} onChange={(event) => change({ notes: event.target.value })} />
          </div>
        </div>
        <div className="cc-section">
          {form.lines.length > 0 && (
            <section className="cc-card cc-section cc-purchase__total" aria-label="Total">
              <h2 className="cc-view__wide">Total</h2>
              <dl className="cc-facts">
                <div><dt>Subtotal</dt><dd>{formatMxn(amounts.subtotal)}</dd></div>
                <div><dt>IVA {toPercent(taxRate)}%</dt><dd>{formatMxn(amounts.tax)}</dd></div>
                <div className="cc-facts__total"><dt>Total</dt><dd>{formatMxn(amounts.total)}</dd></div>
              </dl>
              {amounts.total > 0n && <Alert tone="info">{notice || (role === 'admin' ? 'Como Admin, queda autorizado al crearlo.' : 'Queda autorizado al crearlo si, con lo que ya pediste hoy, no pasas tu límite. Si registraste tú un producto, alguien más debe confirmar su precio.')}</Alert>}
            </section>
          )}
          <div className="cc-only-phone">{save(true)}</div>
        </div>
      </form>
      {isAdding && sold.length > 0 && <AddMaterial sold={sold} supplier={supplier?.name ?? ''} categories={projectId ? categories : undefined} usualCategory={usualCategory} onAdd={(line) => { change({ lines: [...form.lines, line] }); setIsAdding(false); }} onClose={() => setIsAdding(false)} />}
      {slots.action && createPortal(<>{save(true)}{save(false)}</>, slots.action)}
      {slots.footer && createPortal(save(false), slots.footer)}
    </>
  );
}

function Categories({ categories, value, error, onChange }: { categories: Category[]; value: string; error?: string | undefined; onChange: (id: string) => void }) {
  return (
    <SelectField label="Partida" value={value} error={error} hint={categories.length === 0 ? 'Esta obra aún no tiene partidas en su presupuesto.' : undefined} onChange={(event) => onChange(event.target.value)}>
      <option value="">Elige una partida</option>
      {categories.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
    </SelectField>
  );
}

type MaterialsProps = { lines: LineDraft[]; errors: Record<string, string>; /** Only for a project. */ categories: Category[] | undefined; amounts: bigint[]; onChange: (line: LineDraft) => void; onRemove: (line: LineDraft) => void };
/** A table on a desktop and a card for each material on a phone, with the same fields. */
function Materials({ lines, errors, categories, amounts, onChange, onRemove }: MaterialsProps) {
  return (
    <DataTable
      caption="Materiales" rows={lines} rowKey={(line) => line.id} empty={null}
      columns={[
        {
          key: 'name', header: 'Material', cell: (line) => (
            <div className="cc-section cc-grow cc-breaks">
              <strong>{line.name}</strong>
              {categories && <Categories categories={categories} value={line.budget_category_id} error={errors[`category.${line.id}`]} onChange={(budget_category_id) => onChange({ ...line, budget_category_id })} />}
            </div>
          ),
        },
        { key: 'quantity', header: 'Cantidad', cell: (line) => <TextField label={line.unit ? `Cantidad, ${line.unit}` : 'Cantidad'} inputMode="decimal" autoComplete="off" value={line.quantity} error={errors[`quantity.${line.id}`]} onChange={(event) => onChange({ ...line, quantity: event.target.value })} /> },
        { key: 'unit', header: 'Unidad', cell: (line) => line.unit },
        { key: 'price', header: 'Precio', cell: (line) => <TextField label="Precio" inputMode="decimal" autoComplete="off" value={line.price} error={errors[`price.${line.id}`]} onChange={(event) => onChange({ ...line, price: event.target.value })} /> },
        { key: 'total', header: 'Importe', numeric: true, cell: (line) => <strong>{formatMxn(amounts[lines.indexOf(line)]!)}</strong> },
        { key: 'remove', header: 'Quitar', cell: (line) => <Button variant="icon" aria-label={`Quitar ${line.name}`} onClick={() => onRemove(line)}><Icon name="close" /></Button> },
      ]}
    />
  );
}

type AddProps = { sold: Product[]; supplier: string; categories: Category[] | undefined; usualCategory: string; onAdd: (line: LineDraft) => void; onClose: () => void };
function AddMaterial({ sold, supplier, categories, usualCategory, onAdd, onClose }: AddProps) {
  const lineOf = (product: Product) => ({ product_id: product.id, name: product.name, unit: product.unit, price: written(product.current_price_cents) });
  const [line, setLine] = useState<LineDraft>(() => ({ id: crypto.randomUUID(), ...lineOf(sold[0]!), quantity: '', budget_category_id: usualCategory }));
  const product = sold.find((one) => one.id === line.product_id) ?? sold[0]!;
  return (
    <Sheet open title="Agregar material" side onClose={onClose}>
      <form className="cc-section" onSubmit={(event) => { event.preventDefault(); onAdd(line); }} noValidate>
        <SelectField label="Material" value={line.product_id} onChange={({ target }) => setLine({ ...line, ...lineOf(sold.find((one) => one.id === target.value)!) })}>
          {sold.map((one) => <option key={one.id} value={one.id}>{one.name}, {one.unit}</option>)}
        </SelectField>
        <div className="cc-purchase__picture"><Icon name="box" size={48} /></div>
        <div className="cc-pair cc-pair--short cc-pair--top">
          <TextField label="Cantidad" inputMode="decimal" autoComplete="off" value={line.quantity} onChange={({ target }) => setLine({ ...line, quantity: target.value })} />
          <TextField label="Precio" inputMode="decimal" autoComplete="off" value={line.price} onChange={({ target }) => setLine({ ...line, price: target.value })} />
        </div>
        {categories && <Categories categories={categories} value={line.budget_category_id} onChange={(budget_category_id) => setLine({ ...line, budget_category_id })} />}
        <Alert tone="info">Último precio de {supplier}: {formatMxn(BigInt(product.current_price_cents))}{product.priced_on && `, del ${formatDay(product.priced_on)}`}.</Alert>
        <div className="cc-row"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit">Agregar</Button></div>
      </form>
    </Sheet>
  );
}
