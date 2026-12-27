'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { bodyOf, type Draft, newDraft, type Template, withLine, withoutLine, withQuantity, withTemplate, withWork } from '@/core/quotes/domain/draft';
import { ClientStep } from './client-step';
import { ConceptsStep } from './concepts-step';
import { WorkStep } from './work-step';

const steps = ['Cliente', 'Obra', 'Conceptos'];
type Named = { id: string; name: string };
type From = { client?: Named; template?: Template };
/** The step where each thing is corrected. */
const stepOf = (field: string) => (field === 'client_id' ? 0 : field.startsWith('items') ? 2 : 1);

/** Arriving from a client or a template, it is already chosen. One that cannot be read is chosen by hand. */
export function Quoter({ clientId, templateId }: { clientId?: string; templateId?: string }) {
  const client = useLoad<Named>(clientId ? `/api/clients/${encodeURIComponent(clientId)}` : '/api/me');
  const template = useLoad<Template>(templateId ? `/api/quote-templates/${encodeURIComponent(templateId)}` : '/api/me');
  const isReady = client.status !== undefined && template.status !== undefined;
  const named = (id: string | undefined, data: Named | undefined) => (id && data ? { id: data.id, name: data.name } : undefined);
  return isReady
    ? <Wizard from={{ client: named(clientId, client.data), template: templateId ? template.data : undefined }} />
    : <Screen title="Nueva cotización" back="/cotizaciones" needs="quote.create"><LoadingList label="Preparando la cotización" /></Screen>;
}

function Wizard({ from }: { from: From }) {
  const [draft, setDraft] = useState<Draft>(() => withTemplate({ ...newDraft(crypto.randomUUID()), client: from.client }, from.template, () => crypto.randomUUID()));
  const [at, setAt] = useState(from.client ? 1 : 0);
  const [needsClient, setNeedsClient] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const { busy, problem, send } = useSend();
  const reading = useSend();
  const errors = problem?.fields ?? {};
  const wrong = Object.keys(errors).map(stepOf).sort()[0];
  function change(to: (draft: Draft) => Draft) {
    setIsSaved(false);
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
    const saved = draft.version
      ? await send<{ version: number }>('PATCH', `/api/quotes/${draft.id}`, { ...bodyOf(draft), version: draft.version })
      : await send<{ version: number }>('POST', '/api/quotes', { ...bodyOf(draft), id: draft.id });
    if (!saved) return;
    setDraft((one) => ({ ...one, version: saved.version }));
    setIsSaved(true);
  }
  const isLast = at === steps.length - 1;
  const footer = (
    <div className="cc-row">
      {at > 0 && <Button variant="secondary" disabled={busy} onClick={() => go(at - 1)}>Anterior</Button>}
      {isLast ? <Button busy={busy} onClick={save}>Guardar borrador</Button> : <Button onClick={() => go(at + 1)}>Continuar</Button>}
    </div>
  );
  return (
    <Screen title="Nueva cotización" subtitle={draft.client?.name ?? 'Borrador'} back="/cotizaciones" needs="quote.create" footer={footer}>
      <ol className="cc-steps" aria-label="Pasos">
        {steps.map((name, index) => <li key={name} aria-current={index === at ? 'step' : undefined} data-done={index <= at}><span>{index + 1}. {name}</span></li>)}
      </ol>
      {isSaved && <Alert tone="success">Guardamos el borrador.</Alert>}
      {problem && <Alert tone="error" action={wrong !== undefined && wrong !== at && <Button variant="tertiary" className="cc-only-phone" onClick={() => go(wrong)}>Ver qué corregir</Button>}>{problem.message}</Alert>}
      {reading.problem && <Alert tone="error">No pudimos leer esa plantilla. {reading.problem.message}</Alert>}
      <section className="cc-card cc-step" data-current={at === 0} aria-label="Cliente">
        <ClientStep client={draft.client} error={needsClient ? 'Elige un cliente o agrégalo.' : errors.client_id} onChange={(client) => { setNeedsClient(false); change((one) => ({ ...one, client })); }} />
      </section>
      <section className="cc-card cc-step" data-current={at === 1} aria-label="Obra">
        <WorkStep draft={draft} errors={errors} isApplying={reading.busy} onChange={(some) => change((one) => withWork(one, some))} onTemplate={choose} />
      </section>
      <section className="cc-card cc-step" data-current={at === 2} aria-label="Conceptos">
        <ConceptsStep draft={draft} errors={errors} onQuantity={(id, quantity) => change((one) => withQuantity(one, id, quantity))} onAdd={(line) => change((one) => withLine(one, { ...line, id: crypto.randomUUID() }))} onRemove={(id) => change((one) => withoutLine(one, id))} />
      </section>
      <Button className="cc-desktop-action" busy={busy} onClick={save}>Guardar borrador</Button>
    </Screen>
  );
}
