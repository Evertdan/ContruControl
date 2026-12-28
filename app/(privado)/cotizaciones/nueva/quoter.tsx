'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { bodyOf, type Draft, newDraft } from '@/core/quotes/domain/draft';
import { ClientStep } from './client-step';
import { WorkStep } from './work-step';

const steps = ['Cliente', 'Obra'];
type Named = { id: string; name: string };
type From = { client?: Named; template?: Named };

/** Arriving from a client or a template, it is already chosen. One that cannot be read is chosen by hand. */
export function Quoter({ clientId, templateId }: { clientId?: string; templateId?: string }) {
  const client = useLoad<Named>(clientId ? `/api/clients/${encodeURIComponent(clientId)}` : '/api/me');
  const template = useLoad<Named>(templateId ? `/api/quote-templates/${encodeURIComponent(templateId)}` : '/api/me');
  const isReady = client.status !== undefined && template.status !== undefined;
  const named = (id: string | undefined, data: Named | undefined) => (id && data ? { id: data.id, name: data.name } : undefined);
  return isReady
    ? <Wizard from={{ client: named(clientId, client.data), template: named(templateId, template.data) }} />
    : <Screen title="Nueva cotización" back="/cotizaciones" needs="quote.create"><LoadingList label="Preparando la cotización" /></Screen>;
}

function Wizard({ from }: { from: From }) {
  const [draft, setDraft] = useState<Draft>(() => ({ ...newDraft(crypto.randomUUID()), ...from }));
  const [at, setAt] = useState(from.client ? 1 : 0);
  const [needsClient, setNeedsClient] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const { busy, problem, send } = useSend();
  const errors = problem?.fields ?? {};
  function change(some: Partial<Draft>) {
    setIsSaved(false);
    setDraft((one) => ({ ...one, ...some }));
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
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <section className="cc-card cc-step" data-current={at === 0} aria-label="Cliente">
        <ClientStep client={draft.client} error={needsClient ? 'Elige un cliente o agrégalo.' : errors.client_id} onChange={(client) => { setNeedsClient(false); change({ client }); }} />
      </section>
      <section className="cc-card cc-step" data-current={at === 1} aria-label="Obra">
        <WorkStep draft={draft} errors={errors} onChange={change} />
      </section>
      <Button className="cc-desktop-action" busy={busy} onClick={save}>Guardar borrador</Button>
    </Screen>
  );
}
