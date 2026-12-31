'use client';
import Link from 'next/link';
import { useState } from 'react';
import { askPdf } from '@/components/files/pdf';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LoadingList, LoadProblem, Message, StatePanel } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { quoteMessage } from '@/core/quotes/domain/quote-message';
import { type TaxKind, withTax } from '@/core/shared/tax-kind';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { QuoteStatus } from '../../quote-status';

type Quote = { id: string; status: QuoteStatus; folio: string | null; expires_on: string | null; client_id: string | null; project_name: string; total_cents: number; tax_kind?: TaxKind };
type Client = { name: string; contact_name?: string | null; phone?: string | null };
/** What is ready to leave: the link always, and the file if this phone could download it. */
type Package = { url: string; quote: Quote; file?: File };
const money = (cents: number) => formatMxn(BigInt(cents));

/** The PDF as a file to attach. Without it, the link is enough. */
async function fileOf({ id, folio }: Quote): Promise<File | undefined> {
  const pdf = await askPdf(`/api/quotes/${id}/pdf`, '');
  if ('problem' in pdf) return undefined;
  try {
    const answer = await fetch(pdf.url, { signal: AbortSignal.timeout(20_000) });
    return answer.ok ? new File([await answer.blob()], `${folio}.pdf`, { type: 'application/pdf' }) : undefined;
  } catch {
    return undefined;
  }
}

/** Two steps: it is shared, and then the person says that it left. No phone tells us whether the message was sent. */
export function SendQuote({ id }: { id: string }) {
  const { status, data: quote, reload } = useLoad<Quote>(`/api/quotes/${id}`);
  const client = useLoad<Client>(quote?.client_id ? `/api/clients/${quote.client_id}` : '/api/me');
  const { busy, problem, send } = useSend();
  const [ready, setReady] = useState<Package>();
  const [isPreparing, setIsPreparing] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [sent, setSent] = useState<Quote>();
  const person = quote?.client_id ? client.data : undefined;
  const now = sent ?? ready?.quote ?? quote;
  const canShare = now?.status === 'draft' || now?.status === 'sent';

  async function prepare() {
    setNote(undefined);
    setIsPreparing(true);
    const answer = await send<{ token: string; quote: Quote }>('POST', `/api/quotes/${id}/share`);
    if (answer) setReady({ url: `${window.location.origin}/cotizacion/${answer.token}`, quote: answer.quote, file: await fileOf(answer.quote) });
    setIsPreparing(false);
  }
  const askIfSent = () => { if (now?.status === 'draft') setIsAsking(true); };
  async function share() {
    if (!ready) return;
    const { text } = quoteMessage(ready.quote, ready.url, person);
    const withFile = { files: ready.file ? [ready.file] : [], text };
    try {
      await navigator.share(ready.file && navigator.canShare?.(withFile) ? withFile : { text });
      askIfSent();
    } catch (error) {
      // Closing the menu is not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setNote({ tone: 'error', text: 'No pudimos abrir el menú para compartir. Usa WhatsApp o copia el enlace.' });
    }
  }
  async function copy() {
    if (!ready) return;
    const isCopied = await navigator.clipboard?.writeText(ready.url).then(() => true, () => false);
    setNote(isCopied ? { tone: 'success', text: 'Copiamos el enlace.' } : { tone: 'error', text: `No pudimos copiar el enlace. Es este: ${ready.url}` });
    if (isCopied) askIfSent();
  }
  async function confirm() {
    const answer = await send<Quote>('POST', `/api/quotes/${id}/send`);
    setIsAsking(false);
    if (answer) setSent(answer);
  }
  return (
    <Screen title="Enviar cotización" subtitle={now && (now.folio ?? 'Borrador')} back={`/cotizaciones/${id}`} needs="quote.create">
      {status === undefined && <LoadingList label="Cargando la cotización" />}
      {status === 404 && <Message title="No encontramos esta cotización" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !quote && <LoadProblem status={status} title="No pudimos cargar la cotización" onRetry={reload} />}
      {sent && (
        <StatePanel icon="check" tone="success" title="Cotización enviada" detail={(
          <>
            {sent.folio}{person && ` · ${person.name}`}
            {sent.expires_on && <span className="cc-block">Vence el {formatDay(sent.expires_on)}</span>}
            <strong className="cc-amount cc-block">{money(sent.total_cents)}</strong>
          </>
        )}>
          <Link className="cc-btn cc-btn--secondary" href={`/cotizaciones/${id}/cliente`}>Ver lo que recibe el cliente</Link>
          <Link className="cc-btn cc-btn--primary" href="/inicio">Volver al inicio</Link>
        </StatePanel>
      )}
      {now && !sent && (
        <>
          <section className="cc-card" aria-label={`Total${withTax(now.tax_kind)}`}>
            <h2>{now.project_name}</h2>
            <p>{quote?.client_id ? person?.name : 'Sin cliente'}</p>
            <p><strong className="cc-amount">{money(now.total_cents)}</strong></p>
            {now.expires_on && <p className="cc-note">Válida hasta el {formatDay(now.expires_on)}</p>}
          </section>
          {problem && <Alert tone="error" action={Object.keys(problem.fields).length > 0 && <Link className="cc-btn cc-btn--tertiary" href={`/cotizaciones/${id}/editar`}>Completar</Link>}>{problem.message} {Object.values(problem.fields).join(' ')}</Alert>}
          {note && <Alert tone={note.tone}>{note.text}</Alert>}
          {!canShare && <Message title="Esta cotización ya no se puede enviar" detail="Duplícala para enviarla de nuevo." />}
          {canShare && !ready && <Button busy={busy || isPreparing} onClick={() => void prepare()}>{isPreparing ? 'Preparando el envío' : 'Preparar el envío'}</Button>}
          {canShare && ready && (
            <div className="cc-stack">
              {typeof navigator.share === 'function' && <Button onClick={() => void share()}>Compartir</Button>}
              <a className="cc-btn cc-btn--secondary" href={quoteMessage(ready.quote, ready.url, person).whatsapp} target="_blank" rel="noopener noreferrer" onClick={askIfSent}>Abrir WhatsApp</a>
              <Button variant="secondary" onClick={() => void copy()}>Copiar enlace</Button>
              {!ready.file && <p className="cc-note">El mensaje lleva el enlace; desde ahí tu cliente descarga el PDF.</p>}
              {now.status === 'draft' && <Button variant="tertiary" onClick={() => setIsAsking(true)}>Ya la envié</Button>}
            </div>
          )}
        </>
      )}
      <ConfirmDialog open={isAsking} title="¿Ya la enviaste?" confirm="Sí, ya la envié" cancel="Todavía no" danger={false} busy={busy} onConfirm={() => void confirm()} onClose={() => setIsAsking(false)}>
        <p>Tu teléfono no nos avisa si el mensaje salió. Al confirmar, la cotización queda como enviada y ya no se edita.</p>
      </ConfirmDialog>
    </Screen>
  );
}
