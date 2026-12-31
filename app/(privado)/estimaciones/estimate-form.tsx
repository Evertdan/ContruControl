'use client';
import { useToday } from '@/components/navigation/today';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { amortizedRate, type BudgetedItem, measure, percentOf } from '@/core/estimates/domain/progress';
import { addDays } from '@/core/shared/dates';
import { toPercent } from '@/core/shared/percent';
import { ConceptSheet } from './concept-sheet';
import { type Estimable, type Estimate, money, taxOf } from './estimate';
import { ConceptCards, ConceptTable, type Line } from './estimate-concepts';

/** Saving goes at the foot of a phone and beside the title of a desktop, outside the form that says when it can be done. */
function useSaveSlots() {
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const [action, setAction] = useState<HTMLElement | null>(null);
  return { slots: [footer, action], frame: { footer: <div className="cc-slot" ref={setFooter} />, action: <div className="cc-slot" ref={setAction} /> } };
}

/** Of an active project. From the project itself, it is already chosen. */
export function NewEstimate() {
  const { slots, frame } = useSaveSlots();
  const linked = useAskedId('obra');
  const [chosen, setChosen] = useState<string>();
  const { status, data, reload } = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100');
  const projects = data?.data ?? [];
  const project = projects.find(({ id }) => id === (chosen ?? (linked || undefined))) ?? (projects.length === 1 ? projects[0] : undefined);
  return (
    <Screen title="Nueva estimación" subtitle={project?.name} back="/estimaciones" needs="estimate.create" {...frame}>
      {status === undefined && <LoadingList label="Cargando tus obras" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tus obras" onRetry={reload} />}
      {data && projects.length === 0 && <Message title="No tienes obras activas" detail="Solo se estima el avance de una obra activa." />}
      {projects.length > 1 && (
        <SelectField label="Obra" value={project?.id ?? ''} onChange={(event) => setChosen(event.target.value)}>
          <option value="">Elige una obra</option>
          {projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
      {project && <Work key={project.id} projectId={project.id} slots={slots} />}
    </Screen>
  );
}

export function EditEstimate({ id }: { id: string }) {
  const { status, data, reload } = useLoad<Estimate>(`/api/estimates/${id}`);
  const { slots, frame } = useSaveSlots();
  return (
    <Screen title="Editar estimación" back={`/estimaciones/${id}`} needs="estimate.update" {...frame}>
      {status === undefined && <LoadingList label="Cargando la estimación" />}
      {status === 404 && <Message title="No encontramos esta estimación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !data && <LoadProblem status={status} title="No pudimos cargar la estimación" onRetry={reload} />}
      {data && (data.status === 'draft' ? <Work key={data.version} projectId={data.project_id} draft={data} onReload={reload} slots={slots} /> : <Message title="Esta estimación ya no es un borrador" detail="Para corregirla, regrésala primero a borrador." />)}
    </Screen>
  );
}

type WorkProps = { projectId: string; slots: (HTMLElement | null)[]; draft?: Estimate; onReload?: () => void };
/** What is left of the budget. The draft that is being edited does not count as taken. */
function Work({ projectId, slots, draft, onReload }: WorkProps) {
  const { status, data, reload } = useLoad<Estimable>(`/api/projects/${projectId}/estimable${draft ? `?except=${draft.id}` : ''}`);
  if (status === undefined) return <LoadingList label="Buscando el avance por cobrar" />;
  if (!data) return <LoadProblem status={status} title="No pudimos cargar el presupuesto" onRetry={reload} />;
  if (data.items.length === 0) return <Message title="No queda avance por estimar" detail="Todos los conceptos del presupuesto ya están en alguna estimación." />;
  return <Form projectId={projectId} slots={slots} draft={draft} estimable={data} onReload={() => { onReload?.(); reload(); }} />;
}

function Form({ projectId, slots, draft, estimable, onReload }: { projectId: string; slots: (HTMLElement | null)[]; draft: Estimate | undefined; estimable: Estimable; onReload: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const today = useToday();
  // The same while it is open: a lost answer does not save two.
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  const find = (one: string) => estimable.items.find((item) => item.id === one);
  const [lines, setLines] = useState<Line[]>(() => (draft?.items ?? []).filter((one) => find(one.budget_item_id)).map(({ budget_item_id, quantity }) => ({ id: budget_item_id, percent: percentOf(quantity, find(budget_item_id)!.quantity), quantity })));
  const { advance } = estimable;
  const pending = advance?.pending_cents ?? 0;
  const [rate, setRate] = useState(draft?.amortization_rate ?? advance?.rate);
  const [isChecked, setIsChecked] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const free = estimable.items.filter((one) => !lines.some((line) => line.id === one.id));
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
  const now = measured(estimable, lines, rate);
  const priced = estimable.tax_rate !== undefined;
  const amountOf = (line: Line) => (line.quantity ? measured(estimable, [line], rate)?.items[0]!.total_cents : undefined);
  const concepts = {
    lines, find: (one: string) => find(one)!, problems: fields, priced, amountOf,
    onChange: (line: Line) => setLines(lines.map((one) => (one.id === line.id ? line : one))), onRemove: (line: Line) => setLines(lines.filter((one) => one !== line)),
  };
  const add = free.length > 0 && <Button variant="secondary" onClick={() => setIsAdding(true)}><Icon name="add" />Agregar concepto</Button>;
  const save = <Button type="submit" form="estimate" busy={busy}>Guardar borrador</Button>;
  return (
    <>
      <form id="estimate" className={priced ? 'cc-form cc-estimate cc-estimate--priced' : 'cc-form cc-estimate'} onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={isOld ? <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button> : undefined}>{fields.items ?? problem.message}</Alert>}
        <div className="cc-section">
          <div className="cc-only-phone">
            <h2>¿Qué se ejecutó?</h2>
            <ConceptCards {...concepts} />
            {add}
          </div>
          <div className="cc-only-desktop">
            <section className="cc-card cc-work" aria-labelledby="work">
              <div className="cc-split"><h2 id="work">Trabajo ejecutado</h2>{add}</div>
              <ConceptTable {...concepts} total={now?.amounts.subtotal_cents} />
            </section>
          </div>
          {isChecked && lines.length === 0 && <p className="cc-field__error" role="alert">Agrega al menos un concepto.</p>}
        </div>
        {priced && (
          <div className="cc-section cc-estimate__side">
            {now && (now.is_last || now.is_complete) && pending > now.amounts.amortization_cents && <Alert tone="warning">Después de esta estimación quedan {money(pending - now.amounts.amortization_cents)} de anticipo sin descontar. Si no habrá otra, el cliente pagaría de más.</Alert>}
            {pending > 0 && now?.is_last && <p className="cc-note">Es la última estimación: descuenta el anticipo pendiente, {money(now.amounts.amortization_cents)}.</p>}
            {advance && pending > 0 && !now?.is_last && Number(rate !== '0' ? rate : advance.rate) > 0 && (
              <label className="cc-choice"><span><input type="checkbox" checked={rate !== '0'} onChange={({ target }) => setRate(target.checked ? advance.rate : '0')} /> Descontar anticipo, {toPercent(rate !== '0' ? rate! : advance.rate)}%<span className="cc-note cc-block">Quedan {money(pending)} por amortizar</span></span></label>
            )}
            <Preview estimable={estimable} lines={lines} rate={rate} />
          </div>
        )}
        <div className="cc-section">
          <div className="cc-pair">
            <TextField label="Fecha" type="date" name="issue_date" defaultValue={draft?.issue_date ?? today} error={fields.issue_date} />
            <TextField label="Vence" type="date" name="due_date" defaultValue={draft?.due_date ?? addDays(today, 7)} error={fields.due_date} />
          </div>
          <TextAreaField label="Notas (opcional)" name="notes" rows={3} maxLength={2000} defaultValue={draft?.notes ?? ''} error={fields.notes} />
        </div>
      </form>
      {isAdding && <ConceptSheet free={free} priced={priced} amountOf={amountOf} onAdd={(line) => { setLines([...lines, line]); setIsAdding(false); }} onClose={() => setIsAdding(false)} />}
      {slots.map((slot, place) => slot && createPortal(save, slot, String(place)))}
    </>
  );
}

/** The same arithmetic as the server, before saving. A resident does not receive prices, so there is nothing to measure. */
function measured({ items, advance, contract, tax_rate, rounding_cents = 0 }: Estimable, lines: Line[], rate: string | undefined) {
  if (!advance || !tax_rate || rate === undefined || lines.length === 0 || lines.some(({ quantity }) => !quantity)) return undefined;
  const budget = items.map((one) => ({ ...one, taken: Number(one.estimated_quantity) > 0 ? [{ quantity: one.estimated_quantity, total: String(one.estimated_cents) }] : [] })) as BudgetedItem[];
  return measure(budget, lines.map((one) => ({ budget_item_id: one.id, quantity: one.quantity! })), { rounding_cents, amortization_rate: rate, tax_rate, pending_advance: BigInt(advance.pending_cents), ...(contract && { contract_left: BigInt(contract.total_cents - contract.estimated_cents) }) });
}

function Preview({ estimable, lines, rate }: { estimable: Estimable; lines: Line[]; rate: string | undefined }) {
  const { advance, contract, tax_kind, tax_rate } = estimable;
  const amounts = measured(estimable, lines, rate)?.amounts;
  if (!advance || !tax_rate || !amounts) return null;
  const { subtotal_cents, amortization_cents, tax_cents, total_cents } = amounts;
  const said = amortizedRate({ subtotal_cents, amortization_cents, amortization_rate: rate! });
  return (
    <>
      <section className="cc-card cc-section" aria-label="A cobrar">
        <h2 className="cc-only-desktop">A cobrar</h2>
        <dl className="cc-facts">
          <div><dt>Trabajo ejecutado</dt><dd>{money(subtotal_cents)}</dd></div>
          {amortization_cents > 0 && <div><dt><span className="cc-only-phone">Amortización de anticipo</span><span className="cc-only-desktop">{said === undefined ? 'Anticipo pendiente' : `Anticipo, ${toPercent(said)}%`}</span></dt><dd>−{money(amortization_cents)}</dd></div>}
          <div><dt>{taxOf(tax_kind, tax_rate)}</dt><dd>{money(tax_cents)}</dd></div>
          <div className="cc-facts__total"><dt><span className="cc-only-phone">A cobrar</span><span className="cc-only-desktop">Total</span></dt><dd>{money(total_cents)}</dd></div>
        </dl>
      </section>
      {advance.collected_cents > 0 && (
        <section className="cc-card" aria-labelledby="advance">
          <h2 id="advance">Anticipo</h2>
          <dl className="cc-facts">
            <div><dt>Recibido</dt><dd>{money(advance.collected_cents)}</dd></div>
            {advance.withheld_cents > 0 && <div><dt>ISR retenido</dt><dd>{money(advance.withheld_cents)}</dd></div>}
            <div><dt>Ya descontado</dt><dd>{money(advance.amortized_cents)}</dd></div>
            <div><dt>Queda después</dt><dd>{money(advance.pending_cents - amortization_cents)}</dd></div>
          </dl>
        </section>
      )}
      {contract && (
        <section className="cc-card" aria-labelledby="contract">
          <h2 id="contract">Contrato, sin IVA</h2>
          <dl className="cc-facts">
            <div><dt>Valor</dt><dd>{money(contract.total_cents)}</dd></div>
            <div><dt>Ya cobrado</dt><dd>{money(contract.collected_cents)}</dd></div>
            {contract.withheld_cents > 0 && <div><dt>ISR retenido</dt><dd>{money(contract.withheld_cents)}</dd></div>}
            <div><dt>Por cobrar</dt><dd>{money(contract.pending_cents)}</dd></div>
          </dl>
        </section>
      )}
    </>
  );
}
