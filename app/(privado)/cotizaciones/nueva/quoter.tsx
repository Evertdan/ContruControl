'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { bodyOf, type Draft, draftOf, newDraft, type SavedQuote, type Template, withLine, withoutLine, withQuantity, withTemplate, withWork } from '@/core/quotes/domain/draft';
import { formatMxn } from '@/core/shared/money';
import { ClientStep } from './client-step';
import { ConceptsStep } from './concepts-step';
import { ProfitStep } from './profit-step';
import { WorkStep } from './work-step';

const steps = ['Cliente', 'Obra', 'Conceptos', 'Utilidad'];
type Named = { id: string; name: string };
type Company = { tax_rate: string; quote_validity_days: number };
type Saved = { version: number; total_cents: number };
/** The step where each thing is corrected. */
const stepOf = (field: string) => (field === 'client_id' ? 0 : field.startsWith('items') ? 2 : ['project_name', 'surface_m2', 'levels'].includes(field) ? 1 : 3);

/** Arriving from a client or a template, it is already chosen. One that cannot be read is chosen by hand. */
export function Quoter({ clientId, templateId }: { clientId?: string; templateId?: string }) {
  const client = useLoad<Named>(clientId ? `/api/clients/${encodeURIComponent(clientId)}` : '/api/me');
  const template = useLoad<Template>(templateId ? `/api/quote-templates/${encodeURIComponent(templateId)}` : '/api/me');
  const company = useLoad<Company>('/api/settings/organization');
  const isReady = client.status !== undefined && template.status !== undefined;
  const named = (id: string | undefined, data: Named | undefined) => (id && data ? { id: data.id, name: data.name } : undefined);
  if (isReady && company.data) {
    const empty = { ...newDraft(crypto.randomUUID()), client: named(clientId, client.data), validity_days: String(company.data.quote_validity_days) };
    return <Wizard from={withTemplate(empty, templateId ? template.data : undefined, () => crypto.randomUUID())} taxRate={company.data.tax_rate} />;
  }
  return (
    <Screen title="Nueva cotización" back="/cotizaciones" needs="quote.create">{company.status === undefined || company.data ? <LoadingList label="Preparando la cotización" /> : <LoadProblem status={company.status} title="No pudimos preparar la cotización" onRetry={company.reload} />}</Screen>
  );
}

/** Goes on with a draft. What was already sent is not edited: it is copied. */
export function EditQuote({ id }: { id: string }) {
  const { status, data: quote, reload } = useLoad<SavedQuote & { status: string; tax_rate: string }>(`/api/quotes/${id}`);
  const client = useLoad<Named>(quote?.client_id ? `/api/clients/${quote.client_id}` : '/api/me');
  const back = `/cotizaciones/${id}`;
  if (quote?.status === 'draft' && client.data) return <Wizard from={draftOf(quote, quote.client_id ? { id: client.data.id, name: client.data.name } : undefined)} taxRate={quote.tax_rate} back={back} />;
  return (
    <Screen title="Editar cotización" back={back} needs="quote.update">
      {quote && quote.status !== 'draft' ? <Message title="Esta cotización ya no se puede editar" detail="Ábrela y duplícala para cambiarla." />
        : status === 404 ? <Message title="No encontramos esta cotización" detail="Vuelve a la lista para elegir otra." />
        : (status !== undefined && !quote) || (quote && client.status !== undefined) ? <LoadProblem status={quote ? client.status! : status!} title="No pudimos cargar la cotización" onRetry={quote ? client.reload : reload} />
        : <LoadingList label="Cargando la cotización" />}
    </Screen>
  );
}

function Wizard({ from, taxRate, back = '/cotizaciones' }: { from: Draft; taxRate: string; back?: string }) {
  const [draft, setDraft] = useState(from);
  const [at, setAt] = useState(from.client ? 1 : 0);
  const [needsClient, setNeedsClient] = useState(false);
  const [saved, setSaved] = useState<Saved>();
  const { busy, problem, send } = useSend();
  const reading = useSend();
  const errors = problem?.fields ?? {};
  const wrong = Object.keys(errors).map(stepOf).sort()[0];
  function change(to: (draft: Draft) => Draft) {
    setSaved(undefined);
    setDraft(to);
  }
  async function choose(id: string) {
    const template = id ? await reading.send<Template>('GET', `/api/quote-templates/${id}`) : undefined;
    if (template || !id) change((one) => withTemplate(one, template, () => crypto.randomUUID()));
  }
  /** A phone shows one step at a time; its address does not change, so the way back is in the screen. */
  function go(to: number) {
    if (to > 0 && !draft.client) return setNeedsClient(true);
    setAt(to);
    window.scrollTo(0, 0);
  }
  async function save() {
    const answer = draft.version
      ? await send<Saved>('PATCH', `/api/quotes/${draft.id}`, { ...bodyOf(draft), version: draft.version })
      : await send<Saved>('POST', '/api/quotes', { ...bodyOf(draft), id: draft.id });
    if (!answer) return;
    setDraft((one) => ({ ...one, version: answer.version }));
    setSaved(answer);
  }
  const isLast = at === steps.length - 1;
  const footer = (
    <div className="cc-row">
      {at > 0 && <Button variant="secondary" disabled={busy} onClick={() => go(at - 1)}>Anterior</Button>}
      {isLast ? <Button busy={busy} onClick={save}>Guardar borrador</Button> : <Button onClick={() => go(at + 1)}>Continuar</Button>}
    </div>
  );
  return (
    <Screen title={from.version ? 'Editar cotización' : 'Nueva cotización'} subtitle={draft.client?.name ?? 'Borrador'} back={back} needs="quote.create" footer={footer}>
      <ol className="cc-steps" aria-label="Pasos">
        {steps.map((name, index) => <li key={name} aria-current={index === at ? 'step' : undefined} data-done={index <= at}><span>{index + 1}. {name}</span></li>)}
      </ol>
      {saved && <Alert tone="success">Guardamos el borrador. Total para el cliente: {formatMxn(BigInt(saved.total_cents))}.</Alert>}
      {problem && <Alert tone="error" action={wrong !== undefined && wrong !== at && <Button variant="tertiary" className="cc-only-phone" onClick={() => go(wrong)}>Ver qué corregir</Button>}>{problem.message}</Alert>}
      {reading.problem && <Alert tone="error">No pudimos leer esa plantilla. {reading.problem.message}</Alert>}
      <div className="cc-quoter">
        <section className="cc-card cc-step" data-current={at === 0} aria-label="Cliente">
          <ClientStep client={draft.client} error={needsClient ? 'Elige un cliente o agrégalo.' : errors.client_id} onChange={(client) => { setNeedsClient(false); change((one) => ({ ...one, client })); }} />
        </section>
        <section className="cc-card cc-step" data-current={at === 1} aria-label="Obra">
          <WorkStep draft={draft} errors={errors} isApplying={reading.busy} onChange={(some) => change((one) => withWork(one, some))} onTemplate={choose} />
        </section>
        <section className="cc-card cc-step" data-current={at === 2} aria-label="Conceptos">
          <ConceptsStep draft={draft} errors={errors} onQuantity={(id, quantity) => change((one) => withQuantity(one, id, quantity))} onAdd={(line) => change((one) => withLine(one, { ...line, id: crypto.randomUUID() }))} onRemove={(id) => change((one) => withoutLine(one, id))} />
        </section>
        <section className="cc-card cc-step" data-current={at === 3} aria-label="Utilidad">
          <ProfitStep draft={draft} taxRate={taxRate} errors={errors} onChange={(some) => change((one) => ({ ...one, ...some }))} />
        </section>
      </div>
      <Button className="cc-desktop-action" busy={busy} onClick={save}>Guardar borrador</Button>
    </Screen>
  );
}
