'use client';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LoadingList, StatePanel } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import type { PublicQuote } from '@/core/quotes/domain/public-quote';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

type Result = PublicQuote | { problem: 'gone' | 'busy' | 'offline' | 'error' };
type Item = PublicQuote['items'][number];
const money = (cents: number) => formatMxn(BigInt(cents));
const columns = [
  { key: 'name', header: 'Concepto', cell: (item: Item) => <strong>{item.name}</strong> },
  { key: 'unit', header: 'Unidad', cell: (item: Item) => item.unit },
  { key: 'quantity', header: 'Cantidad', numeric: true, cell: (item: Item) => item.quantity },
  { key: 'price', header: 'Precio unitario', numeric: true, cell: (item: Item) => money(item.unit_price_cents) },
  { key: 'total', header: 'Importe', numeric: true, cell: (item: Item) => money(item.total_cents) },
];
const problems = {
  gone: { icon: 'file', title: 'Este enlace ya no funciona', detail: 'Venció o la empresa lo cambió. Pide uno nuevo a quien te lo envió.' },
  busy: { icon: 'clock', title: 'Espera unos minutos', detail: 'Hubo muchos intentos desde tu conexión.' },
  offline: { icon: 'cloud', title: 'Sin conexión', detail: 'Conéctate a internet para ver la cotización.' },
  error: { icon: 'warning', title: 'No pudimos mostrar la cotización', detail: 'Intenta de nuevo en unos minutos.' },
} as const;

async function load(token: string): Promise<Result> {
  try {
    const answer = await fetch(`/api/public/quotes/${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15_000) });
    if (answer.ok) return await answer.json();
    return { problem: answer.status === 404 ? 'gone' : answer.status === 429 ? 'busy' : 'error' };
  } catch {
    return { problem: navigator.onLine ? 'error' : 'offline' };
  }
}

export function QuoteView({ token }: { token: string }) {
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(true);
  const show = useCallback((next: Result) => { setResult(next); setBusy(false); }, []);
  useEffect(() => void load(token).then(show), [token, show]);

  if (!result) return <><h1>Cotización</h1><LoadingList label="Abriendo la cotización" /></>;
  if ('problem' in result) {
    const { icon, title, detail } = problems[result.problem];
    return (
      <>
        <h1>Cotización</h1>
        <StatePanel icon={icon} tone={result.problem === 'error' ? 'error' : 'primary'} title={title} detail={detail}>
          {result.problem !== 'gone' && <Button busy={busy} onClick={() => { setBusy(true); void load(token).then(show); }}>Intentar de nuevo</Button>}
        </StatePanel>
      </>
    );
  }
  return <><QuoteDocument quote={result} /><Actions token={token} quote={result} onChange={show} /><MadeWith /></>;
}

function QuoteDocument({ quote }: { quote: PublicQuote }) {
  const { company } = quote;
  return (
    <>
      {quote.status === 'accepted' && <Alert tone="success">Aceptaste esta cotización. {company.name} te contactará para iniciar.</Alert>}
      {quote.status === 'rejected' && <Alert tone="info">{company.name} ya recibió tu respuesta.</Alert>}
      <article className="cc-quote">
        <header>
          {/* eslint-disable-next-line @next/next/no-img-element -- its address ends in 5 minutes, so nothing can keep it */}
          {company.logo_url && <img src={company.logo_url} alt="" className="cc-quote__logo" />}
          <div>
            <p className="cc-quote__company">{company.name}</p>
            {company.phone && <p><a href={`tel:${company.phone}`}>{formatPhone(company.phone)}</a></p>}
          </div>
          <div>
            <p><strong>{quote.folio}</strong></p>
            <p>Emitida el {formatDay(quote.issued_on)}</p>
            <p>Válida hasta el {formatDay(quote.expires_on)}</p>
          </div>
        </header>
        <div className="cc-quote__title"><h1>{quote.project_name}</h1><p>Preparada para {quote.client_name}</p></div>
        <DataTable caption="Conceptos" columns={columns} rows={quote.items} rowKey={(item) => `${quote.items.indexOf(item)}`} empty={null} />
        <dl>
          {quote.rounding_cents !== 0 && <><dt>Ajuste por redondeo</dt><dd>{money(quote.rounding_cents)}</dd></>}
          <dt>Subtotal</dt><dd>{money(quote.subtotal_cents)}</dd>
          <dt>IVA {Number((Number(quote.tax_rate) * 100).toFixed(4))} %</dt><dd>{money(quote.tax_cents)}</dd>
          <dt>Total</dt><dd>{money(quote.total_cents)}</dd>
        </dl>
        <footer>
          <p><strong>Forma de pago:</strong> {(quote.payment_terms ?? 'Por acordar').replace(/\.+$/, '')}. Importes en MXN.</p>
          {quote.notes && <p className="cc-quote__notes"><strong>Notas:</strong> {quote.notes}</p>}
        </footer>
      </article>
    </>
  );
}

const MadeWith = () => (
  // eslint-disable-next-line @next/next/no-img-element -- a fixed vector needs no optimization
  <p className="cc-quote__made">Hecho con <img src="/brand/logo-horizontal.svg" alt="ContruControl" width={109} height={28} /></p>
);

type Decision = 'accepted' | 'rejected';
const noAnswer = 'No pudimos enviar tu respuesta. Revisa tu conexión e intenta de nuevo.';
const noPdf = 'No pudimos preparar el PDF. Intenta de nuevo en unos minutos.';
/** Asks until the server has the PDF, and then opens it. Says what went wrong, if anything did. */
async function download(token: string): Promise<string | undefined> {
  const address = `/api/public/quotes/${encodeURIComponent(token)}/pdf`;
  try {
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const answer = await fetch(address, { signal: AbortSignal.timeout(15_000) });
      // The browser downloads the file and this page stays.
      if (answer.status === 200) return void window.location.assign((await answer.json()).url);
      if (answer.status === 404) return 'Este enlace ya no funciona. Pide uno nuevo a quien te lo envió.';
      if (answer.status === 429) return 'Hubo muchos intentos desde tu conexión. Espera unos minutos.';
      if (answer.status !== 202) return noPdf;
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    return noPdf;
  } catch {
    return navigator.onLine ? noPdf : 'Conéctate a internet para descargar el PDF.';
  }
}

/** An answer cannot be undone from here, so it asks before sending it. */
function Actions({ token, quote, onChange }: { token: string; quote: PublicQuote; onChange: (next: Result) => void }) {
  const [asked, setAsked] = useState<Decision>('accepted');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [noFile, setNoFile] = useState<string>();
  const ask = (decision: Decision) => { setAsked(decision); setFailed(undefined); setOpen(true); };
  const send = async () => {
    setBusy(true);
    try {
      const answer = await fetch(`/api/public/quotes/${encodeURIComponent(token)}/decide`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: asked }), signal: AbortSignal.timeout(15_000),
      });
      // Somebody answered or changed it before: show how it is now.
      if (answer.ok || answer.status === 404 || answer.status === 409) return onChange(answer.ok ? await answer.json() : await load(token));
      setFailed(answer.status === 429 ? 'Hubo muchos intentos desde tu conexión. Espera unos minutos y vuelve a responder.' : noAnswer);
    } catch {
      setFailed(noAnswer);
    }
    setBusy(false);
    setOpen(false);
  };
  const getPdf = async () => { setNoFile(undefined); setPreparing(true); setNoFile(await download(token)); setPreparing(false); };
  const accepts = asked === 'accepted';
  return (
    <>
      {failed && <Alert tone="error">{failed}</Alert>}
      {noFile && <Alert tone="error">{noFile}</Alert>}
      <div className="cc-quote__answer">
        <Button variant="secondary" busy={preparing} onClick={() => void getPdf()}>{preparing ? 'Preparando el PDF' : 'Descargar PDF'}</Button>
        {quote.status === 'sent' && (
          <>
            <Button variant="secondary" onClick={() => ask('rejected')}>No me interesa</Button>
            <Button onClick={() => ask('accepted')}>Aceptar cotización</Button>
          </>
        )}
      </div>
      <ConfirmDialog open={open} title={accepts ? '¿Aceptar la cotización?' : '¿Rechazar la cotización?'} confirm={accepts ? 'Sí, aceptar' : 'Sí, rechazar'} danger={!accepts} busy={busy} onConfirm={() => void send()} onClose={() => setOpen(false)}>
        <p>{accepts ? `Avisaremos a ${quote.company.name} que aceptas ${money(quote.total_cents)} con IVA.` : `Avisaremos a ${quote.company.name} que no te interesa.`}</p>
      </ConfirmDialog>
    </>
  );
}
