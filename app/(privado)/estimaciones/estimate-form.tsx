'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { type BudgetedItem, measure, percentOf, quantityOf } from '@/core/estimates/domain/progress';
import { addDays, todayIn } from '@/core/shared/dates';
import { toPercent } from '@/core/shared/percent';
import { type Estimable, type Estimate, money, type Open } from './estimate';

/** Of an active project. From the project itself, it is already chosen. */
export function NewEstimate() {
  const linked = useAskedId('obra');
  const [chosen, setChosen] = useState<string>();
  const { status, data, reload } = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100');
  const projects = data?.data ?? [];
  const project = projects.find(({ id }) => id === (chosen ?? (linked || undefined))) ?? (projects.length === 1 ? projects[0] : undefined);
  return (
    <Screen title="Nueva estimación" subtitle={project?.name} back="/estimaciones" needs="estimate.create">
      {status === undefined && <LoadingList label="Cargando tus obras" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tus obras" onRetry={reload} />}
      {data && projects.length === 0 && <Message title="No tienes obras activas" detail="Solo se estima el avance de una obra activa." />}
      {projects.length > 1 && (
        <SelectField label="Obra" value={project?.id ?? ''} onChange={(event) => setChosen(event.target.value)}>
          <option value="">Elige una obra</option>
          {projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
      {project && <Work key={project.id} projectId={project.id} />}
    </Screen>
  );
}

export function EditEstimate({ id }: { id: string }) {
  const { status, data, reload } = useLoad<Estimate>(`/api/estimates/${id}`);
  return (
    <Screen title="Editar estimación" back={`/estimaciones/${id}`} needs="estimate.update">
      {status === undefined && <LoadingList label="Cargando la estimación" />}
      {status === 404 && <Message title="No encontramos esta estimación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !data && <LoadProblem status={status} title="No pudimos cargar la estimación" onRetry={reload} />}
      {data && (data.status === 'draft' ? <Work key={data.version} projectId={data.project_id} draft={data} onReload={reload} /> : <Message title="Esta estimación ya no es un borrador" detail="Para corregirla, regrésala primero a borrador." />)}
    </Screen>
  );
}

type WorkProps = { projectId: string; draft?: Estimate; onReload?: () => void };
/** What is left of the budget. The draft that is being edited does not count as taken. */
function Work({ projectId, draft, onReload }: WorkProps) {
  const { status, data, reload } = useLoad<Estimable>(`/api/projects/${projectId}/estimable${draft ? `?except=${draft.id}` : ''}`);
  if (status === undefined) return <LoadingList label="Buscando el avance por cobrar" />;
  if (!data) return <LoadProblem status={status} title="No pudimos cargar el presupuesto" onRetry={reload} />;
  if (data.items.length === 0) return <Message title="No queda avance por estimar" detail="Todos los conceptos del presupuesto ya están en alguna estimación." />;
  return <Form projectId={projectId} draft={draft} estimable={data} onReload={() => { onReload?.(); reload(); }} />;
}

type Line = { id: string; percent: string; /** Nothing while the percentage is wrong. */ quantity: string | undefined };
function Form({ projectId, draft, estimable, onReload }: { projectId: string; draft: Estimate | undefined; estimable: Estimable; onReload: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  // The same while it is open: a lost answer does not save two.
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  const find = (one: string) => estimable.items.find((item) => item.id === one);
  const [lines, setLines] = useState<Line[]>(() => (draft?.items ?? []).filter((one) => find(one.budget_item_id)).map(({ budget_item_id, quantity }) => ({ id: budget_item_id, percent: percentOf(quantity, find(budget_item_id)!.quantity), quantity })));
  const { advance } = estimable;
  const [rate, setRate] = useState(draft?.amortization_rate ?? advance?.rate);
  const [isChecked, setIsChecked] = useState(false);
  const free = estimable.items.filter((one) => !lines.some((line) => line.id === one.id));
  const change = (line: Line) => setLines(lines.map((one) => (one.id === line.id ? line : one)));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsChecked(true);
    if (busy || lines.length === 0 || lines.some(({ quantity }) => !quantity)) return;
    const { issue_date, due_date, notes } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const body = { issue_date, due_date, notes: notes || null, items: lines.map((line) => ({ budget_item_id: line.id, quantity: line.quantity })), ...(rate !== undefined && { amortization_rate: rate }) };
    const saved = await (draft ? send<Estimate>('PATCH', `/api/estimates/${id}`, { version: draft.version, ...body }) : send<Estimate>('POST', '/api/estimates', { id, project_id: projectId, ...body }));
    if (saved) router.push(`/estimaciones/${id}`);
  }
  const { fields = {} } = problem ?? {};
  const isOld = problem?.code === 'VERSION_CONFLICT';
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={isOld ? <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button> : undefined}>{fields.items ?? problem.message}</Alert>}
      <h2>¿Qué se ejecutó?</h2>
      {lines.map((line, place) => <Concept key={line.id} item={find(line.id)!} line={line} problem={fields[`items.${place}.quantity`]} onChange={change} amount={line.quantity ? measured(estimable, [line], rate)?.items[0]!.total_cents : undefined} onRemove={() => setLines(lines.filter((one) => one !== line))} />)}
      {isChecked && lines.length === 0 && <p className="cc-field__error" role="alert">Agrega al menos un concepto.</p>}
      {free.length > 0 && (
        <SelectField label="Agregar concepto" value="" hint="Solo aparecen los que tienen avance por cobrar." onChange={({ target }) => { const item = find(target.value); if (item) setLines([...lines, { id: item.id, percent: percentOf(item.pending_quantity, item.quantity), quantity: item.pending_quantity }]); }}>
          <option value="">Elige un concepto</option>
          {free.map((one) => <option key={one.id} value={one.id}>{one.name} · quedan {percentOf(one.pending_quantity, one.quantity)}%</option>)}
        </SelectField>
      )}
      {advance && advance.pending_cents > 0 && Number(rate !== '0' ? rate : advance.rate) > 0 && (
        <label className="cc-choice"><span><input type="checkbox" checked={rate !== '0'} onChange={({ target }) => setRate(target.checked ? advance.rate : '0')} /> Descontar anticipo, {toPercent(rate !== '0' ? rate! : advance.rate)}%<span className="cc-note cc-block">Quedan {money(advance.pending_cents)} por amortizar</span></span></label>
      )}
      <Preview estimable={estimable} lines={lines} rate={rate} />
      <div className="cc-pair">
        <TextField label="Fecha" type="date" name="issue_date" defaultValue={draft?.issue_date ?? today} error={fields.issue_date} />
        <TextField label="Vence" type="date" name="due_date" defaultValue={draft?.due_date ?? addDays(today, 7)} error={fields.due_date} />
      </div>
      <TextAreaField label="Notas (opcional)" name="notes" rows={3} maxLength={2000} defaultValue={draft?.notes ?? ''} error={fields.notes} />
      <Button type="submit" busy={busy}>Guardar borrador</Button>
    </form>
  );
}

type ConceptProps = { item: Open; line: Line; problem: string | undefined; onChange: (line: Line) => void; amount: number | undefined; onRemove: () => void };
function Concept({ item, line: { id, percent, quantity }, problem, onChange, amount, onRemove }: ConceptProps) {
  const left = percentOf(item.pending_quantity, item.quantity);
  return (
    <section className="cc-card cc-section" aria-label={item.name}>
      <div className="cc-split"><div><h3>{item.name}</h3><p className="cc-note">{item.category}{item.total_price_cents !== undefined && ` · contratado ${money(item.total_price_cents)}`}</p></div><Button variant="tertiary" aria-label={`Quitar ${item.name}`} onClick={onRemove}>Quitar</Button></div>
      <TextField
        label="Avance a cobrar %" inputMode="decimal" autoComplete="off" value={percent} error={problem ?? (quantity ? undefined : `Escribe un avance mayor a 0 y de hasta ${left}%.`)}
        hint={quantity && `Son ${quantity} de ${item.quantity} ${item.unit}. Quedan ${left}% por estimar.`} onChange={({ target }) => onChange({ id, percent: target.value, quantity: quantityOf(target.value, item) })}
      />
      {amount !== undefined && <dl className="cc-facts"><div><dt>Importe</dt><dd>{money(amount)}</dd></div></dl>}
    </section>
  );
}

/** The same arithmetic as the server, before saving. A resident does not receive prices, so there is nothing to measure. */
function measured({ items, advance, tax_rate, rounding_cents = 0 }: Estimable, lines: Line[], rate: string | undefined) {
  if (!advance || !tax_rate || rate === undefined || lines.length === 0 || lines.some(({ quantity }) => !quantity)) return undefined;
  const budget = items.map((one) => ({ ...one, taken: Number(one.estimated_quantity) > 0 ? [{ quantity: one.estimated_quantity, total: String(one.estimated_cents) }] : [] })) as BudgetedItem[];
  return measure(budget, lines.map((one) => ({ budget_item_id: one.id, quantity: one.quantity! })), { rounding_cents, amortization_rate: rate, tax_rate, pending_advance: BigInt(advance.pending_cents) });
}

function Preview({ estimable, lines, rate }: { estimable: Estimable; lines: Line[]; rate: string | undefined }) {
  const { advance, tax_rate } = estimable;
  const amounts = measured(estimable, lines, rate)?.amounts;
  if (!advance || !tax_rate || !amounts) return null;
  const { subtotal_cents, amortization_cents, tax_cents, total_cents } = amounts;
  return (
    <>
      <section className="cc-card" aria-label="A cobrar">
        <dl className="cc-facts">
          <div><dt>Trabajo ejecutado</dt><dd>{money(subtotal_cents)}</dd></div>
          {amortization_cents > 0 && <div><dt>Amortización de anticipo</dt><dd>−{money(amortization_cents)}</dd></div>}
          <div><dt>IVA {toPercent(tax_rate)}%</dt><dd>{money(tax_cents)}</dd></div>
          <div className="cc-facts__total"><dt>A cobrar</dt><dd>{money(total_cents)}</dd></div>
        </dl>
      </section>
      {advance.collected_cents > 0 && (
        <section className="cc-card" aria-labelledby="advance">
          <h2 id="advance">Anticipo</h2>
          <dl className="cc-facts">
            <div><dt>Recibido</dt><dd>{money(advance.collected_cents)}</dd></div>
            <div><dt>Ya descontado</dt><dd>{money(advance.amortized_cents)}</dd></div>
            <div><dt>Queda después</dt><dd>{money(advance.pending_cents - amortization_cents)}</dd></div>
          </dl>
        </section>
      )}
    </>
  );
}
