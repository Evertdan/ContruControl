'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useRecords } from '@/components/offline/sync';
import { useAskedId } from '@/components/use-asked-id';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { asCopy, bodyOf, type Draft, draftOf, newDraft, type SavedQuote, type Template, withLine, withoutLine, withQuantity, withTemplate, withWork } from '@/core/quotes/domain/draft';
import { formatMxn } from '@/core/shared/money';
import { dropDraft, keepDraft } from '@/lib/offline/drafts';
import { ClientStep } from './client-step';
import { ConceptsStep } from './concepts-step';
import { Kept, type KeptQuote } from './kept';
import { ProfitStep } from './profit-step';
import { useTiming } from './use-timing';
import { WorkStep } from './work-step';

const steps = ['Cliente', 'Obra', 'Conceptos', 'Utilidad'];
type Named = { id: string; name: string };
type Company = { tax_rate: string; quote_validity_days: number };
type Saved = { version: number; total_cents: number };
/** The step where each thing is corrected. */
const stepOf = (field: string) => (field === 'client_id' ? 0 : field.startsWith('items') ? 2 : ['project_name', 'location', 'surface_m2', 'levels', 'tax_kind', 'material_share'].includes(field) ? 1 : 3);

type Start = { clientId?: string; templateId?: string };
/** The one that was being written on this phone goes first, also without a signal. */
export function Quoter(start: Start) {
  // Without a signal only this address opens, so a saved one that was being edited goes on here.
  const kept = useAskedId('borrador');
  if (kept) return <EditQuote key={kept} id={kept} />;
  return <Kept place="quote:new" back="/cotizaciones" resume={({ draft, taxRate }) => <Wizard from={draft} taxRate={taxRate} place="quote:new" />}><NewQuote {...start} /></Kept>;
}
export function EditQuote({ id }: { id: string }) {
  const place = `quote:${id}`;
  return <Kept place={place} back={`/cotizaciones/${id}`} resume={({ draft, taxRate }) => <Wizard from={draft} taxRate={taxRate} place={place} back={`/cotizaciones/${id}`} />}><SavedDraft id={id} place={place} /></Kept>;
}

/** Arriving from a client or a template, it is already chosen. One that cannot be read is chosen by hand. */
function NewQuote({ clientId, templateId }: Start) {
  const client = useLoad<Named>(clientId ? `/api/clients/${encodeURIComponent(clientId)}` : '/api/me');
  const template = useLoad<Template>(templateId ? `/api/quote-templates/${encodeURIComponent(templateId)}` : '/api/me');
  const company = useLoad<Company>('/api/settings/organization');
  // Without a signal, the VAT that this phone downloaded; the days are the ones of the company when it is saved.
  const [kept] = useRecords<{ tax_rate: string }>(company.status === 0 ? 'company' : undefined) ?? [];
  const known: Partial<Company> | undefined = company.data ?? kept;
  const isReady = client.status !== undefined && template.status !== undefined;
  const named = (id: string | undefined, data: Named | undefined) => (id && data ? { id: data.id, name: data.name } : undefined);
  if (isReady && known?.tax_rate) {
    const empty = { ...newDraft(crypto.randomUUID()), client: named(clientId, client.data), validity_days: String(known.quote_validity_days ?? '') };
    return <Wizard from={withTemplate(empty, templateId ? template.data : undefined, () => crypto.randomUUID())} taxRate={known.tax_rate} place="quote:new" isMeasured />;
  }
  return (
    <Screen title="Nueva cotización" back="/cotizaciones" needs="quote.create">{company.status === undefined || company.data ? <LoadingList label="Preparando la cotización" /> : <LoadProblem status={company.status} title="No pudimos preparar la cotización" onRetry={company.reload} />}</Screen>
  );
}

/** Goes on with a draft. What was already sent is not edited: it is copied. */
function SavedDraft({ id, place }: { id: string; place: string }) {
  const { status, data: quote, reload } = useLoad<SavedQuote & { status: string; tax_rate: string; /** Of an exempt quote: the rate it was calculated with. */ material_tax_rate?: string | null }>(`/api/quotes/${id}`);
  const client = useLoad<Named>(quote?.client_id ? `/api/clients/${quote.client_id}` : '/api/me');
  const back = `/cotizaciones/${id}`;
  if (quote?.status === 'draft' && client.data) return <Wizard from={draftOf(quote, quote.client_id ? { id: client.data.id, name: client.data.name } : undefined)} taxRate={quote.material_tax_rate ?? quote.tax_rate} place={place} back={back} />;
  return (
    <Screen title="Editar cotización" back={back} needs="quote.update">
      {quote && quote.status !== 'draft' ? <Message title="Esta cotización ya no se puede editar" detail="Ábrela y duplícala para cambiarla." />
        : status === 404 ? <Message title="No encontramos esta cotización" detail="Vuelve a la lista para elegir otra." />
        : (status !== undefined && !quote) || (quote && client.status !== undefined) ? <LoadProblem status={quote ? client.status! : status!} title="No pudimos cargar la cotización" onRetry={quote ? client.reload : reload} />
        : <LoadingList label="Cargando la cotización" />}
    </Screen>
  );
}

type WizardProps = { from: Draft; taxRate: string; /** Where this phone keeps it. */ place: string; back?: string; /** Written from the start: one that goes on later would count only a part. */ isMeasured?: boolean };
function Wizard({ from, taxRate, place, back = '/cotizaciones', isMeasured = false }: WizardProps) {
  const { userId, organization: { id: organizationId } } = useMember();
  // As it was when it was opened: `from` is made again each time that the screen above is drawn.
  const [start] = useState(from);
  const [draft, setDraft] = useState(start);
  const [at, setAt] = useState(from.client ? 1 : 0);
  const sendTiming = useTiming(at, isMeasured);
  const [needsClient, setNeedsClient] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const [cannotKeep, setCannotKeep] = useState(false);
  const latest = useRef(draft);
  // Each change stays on the phone until the server has it: closing the app or losing the signal loses nothing.
  useEffect(() => {
    latest.current = draft;
    const account = { userId, organizationId };
    if (saved) void dropDraft(account, place).catch(() => {});
    else if (draft !== start) keepDraft<KeptQuote>(account, place, { draft, taxRate }).then(() => setCannotKeep(false), () => setCannotKeep(true));
  }, [draft, saved, start, taxRate, place, userId, organizationId]);
  const { busy, problem, send } = useSend();
  const reading = useSend();
  const errors = problem?.fields ?? {};
  const wrong = Object.keys(errors).map(stepOf).sort()[0];
  function change(to: (draft: Draft) => Draft) {
    setSaved(undefined);
    setDraft(to);
  }
  const templates = useRecords<Template>('quote_template');
  async function choose(id: string) {
    const template = id ? ((await reading.send<Template>('GET', `/api/quote-templates/${id}`)) ?? templates?.find((one) => one.id === id)) : undefined;
    if (template) reading.forget();
    if (template || !id) change((one) => withTemplate(one, template, () => crypto.randomUUID()));
  }
  /** A phone shows one step at a time; its address does not change, so the way back is in the screen. */
  function go(to: number) {
    if (to > 0 && !draft.client) return setNeedsClient(true);
    setAt(to);
    window.scrollTo(0, 0);
  }
  async function save(draft: Draft) {
    const answer = draft.version
      ? await send<Saved>('PATCH', `/api/quotes/${draft.id}`, { ...bodyOf(draft), version: draft.version })
      : await send<Saved>('POST', '/api/quotes', { ...bodyOf(draft), id: draft.id });
    if (!answer) return;
    sendTiming();
    // What was written while it travelled is not in the server yet.
    const isWhole = latest.current === draft;
    setDraft((one) => ({ ...one, version: answer.version }));
    if (isWhole) setSaved(answer);
  }
  /** Somebody else saved it first: theirs stays, and this one becomes another quote. */
  function saveCopy() {
    const copy = asCopy(draft, () => crypto.randomUUID());
    latest.current = copy;
    setDraft(copy);
    void save(copy);
  }
  // Also when somebody sent it meanwhile: it is not edited any more, but what was written here is not lost.
  const hasConflict = ['VERSION_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'INVALID_TRANSITION'].includes(problem?.code ?? '');
  const isLast = at === steps.length - 1;
  const footer = (
    <div className="cc-row">
      {at > 0 && <Button variant="secondary" disabled={busy} onClick={() => go(at - 1)}>Anterior</Button>}
      {isLast ? <Button busy={busy} onClick={() => void save(draft)}>Guardar borrador</Button> : <Button onClick={() => go(at + 1)}>Continuar</Button>}
    </div>
  );
  return (
    <Screen title={draft.version ? 'Editar cotización' : 'Nueva cotización'} subtitle={draft.client?.name ?? 'Borrador'} back={back} needs="quote.create" footer={footer} action={<Button busy={busy} onClick={() => void save(draft)}>Guardar borrador</Button>}>
      <ol className="cc-steps" aria-label="Pasos">
        {steps.map((name, index) => <li key={name} aria-current={index === at ? 'step' : undefined} data-done={index <= at}><span>{index + 1}. {name}</span></li>)}
      </ol>
      {saved && <Alert tone="success" action={<Link className="cc-btn cc-btn--tertiary" href={`/cotizaciones/${draft.id}/enviar`}>Enviar al cliente</Link>}>Guardamos el borrador. Total para el cliente: {formatMxn(BigInt(saved.total_cents))}.</Alert>}
      {problem && <Alert tone="error" action={hasConflict ? <Button variant="tertiary" busy={busy} onClick={saveCopy}>Guardar la mía como copia</Button> : wrong !== undefined && wrong !== at && <Button variant="tertiary" className="cc-only-phone" onClick={() => go(wrong)}>Ver qué corregir</Button>}>{problem.message}{!problem.code && !cannotKeep && ' Tus cambios siguen en este dispositivo.'}</Alert>}
      {cannotKeep && <Alert tone="warning">Este teléfono no pudo guardar tus cambios. Guarda el borrador antes de salir.</Alert>}
      {reading.problem && <Alert tone="error">No pudimos leer esa plantilla. {reading.problem.message}</Alert>}
      <div className="cc-quoter">
        <section className="cc-card cc-step" data-step={0} data-current={at === 0} aria-label="Cliente">
          <ClientStep client={draft.client} error={needsClient ? 'Elige un cliente o agrégalo.' : errors.client_id} onChange={(client) => { setNeedsClient(false); change((one) => ({ ...one, client })); }} />
        </section>
        <section className="cc-card cc-step" data-step={1} data-current={at === 1} aria-label="Obra">
          <WorkStep draft={draft} errors={errors} isApplying={reading.busy} onChange={(some) => change((one) => withWork(one, some))} onTemplate={choose} />
        </section>
        <section className="cc-card cc-step" data-step={2} data-current={at === 2} aria-label="Conceptos">
          <ConceptsStep draft={draft} errors={errors} onQuantity={(id, quantity) => change((one) => withQuantity(one, id, quantity))} onAdd={(line) => change((one) => withLine(one, { ...line, id: crypto.randomUUID() }))} onRemove={(id) => change((one) => withoutLine(one, id))} />
        </section>
        <section className="cc-card cc-step" data-step={3} data-current={at === 3} aria-label="Utilidad">
          <ProfitStep draft={draft} taxRate={taxRate} errors={errors} onChange={(some) => change((one) => ({ ...one, ...some }))} />
        </section>
      </div>
    </Screen>
  );
}
