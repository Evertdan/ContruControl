'use client';
import { type ReactNode, useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { Screen } from '@/components/navigation/screen';
import { momentDay } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { amortizedRate, percentOf } from '@/core/estimates/domain/progress';
import { formatDay } from '@/core/shared/dates';
import { measure } from '@/core/shared/measure';
import { toPercent } from '@/core/shared/percent';
import { type Estimate, money, statuses, taxOf } from '../estimate';
import { CollectLink, Decide } from './decide';
import { Photos } from './photos';
import { SignatureSheet } from './signature-sheet';

/** What was built, what it is worth and what the client answered. A resident sees no amount. */
export function EstimateDetail({ id, isCancelling = false }: { id: string; isCancelling?: boolean }) {
  const [isAsked, setIsAsked] = useState(isCancelling);
  const { status, data: estimate, reload } = useLoad<Estimate>(`/api/estimates/${id}`);
  const project = useLoad<{ name: string }>(estimate ? `/api/projects/${estimate.project_id}` : '/api/me').data;
  // Once: neither a change that arrives later nor opening the page again asks for it.
  const forget = () => { setIsAsked(false); window.history.replaceState(null, '', window.location.pathname); };
  const [isPrinting, setIsPrinting] = useState(false);
  const seesMoney = estimate?.total_cents !== undefined;
  const title = estimate ? (estimate.folio ?? 'Borrador') : 'Estimación';
  const print = () => setIsPrinting(true);
  const action = estimate && (
    <>
      {seesMoney && <Button variant="secondary" onClick={print}><Icon name="download" />Descargar PDF</Button>}
      <CollectLink estimate={estimate} />
    </>
  );
  const footer = seesMoney && <div className="cc-row"><Button variant="secondary" onClick={print}><Icon name="upload" />Compartir</Button><CollectLink estimate={estimate} isShort /></div>;
  const state = estimate && statuses[estimate.status];
  const day = estimate && (estimate.status === 'approved' ? `Vence el ${formatDay(estimate.due_date)}` : `Emitida el ${formatDay(estimate.issue_date)}`);
  return (
    <Screen title={title} subtitle={estimate && project?.name} back="/estimaciones" needs="estimate.read" action={action} footer={footer || undefined}>
      {status === undefined && <LoadingList label="Cargando la estimación" />}
      {status === 404 && <Message title="No encontramos esta estimación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !estimate && <LoadProblem status={status} title="No pudimos cargar la estimación" onRetry={reload} />}
      {estimate && (
        <>
          <div className={seesMoney ? 'cc-only-phone' : 'cc-stack'}>
            <section className="cc-card cc-hero" aria-label="Estado">
              <Badge tone={state!.tone} icon={state!.icon}>{state!.label}</Badge>
              {seesMoney && <p><strong className="cc-amount">{money(estimate.total_cents)}</strong></p>}
              <p className="cc-note">{day}</p>
            </section>
          </div>
          {seesMoney && <div className="cc-only-desktop"><Figures estimate={estimate} day={day!} /></div>}
          {estimate.status_reason && <Alert tone="info">Motivo: {estimate.status_reason}</Alert>}
          <div className="cc-followed">
            <div><Work estimate={estimate} /></div>
            <div>
              {seesMoney && <Amounts estimate={estimate} />}
              <Tracking estimate={estimate} />
            </div>
            <div>
              <Signatures estimate={estimate} />
              {estimate.notes && <section className="cc-card" aria-labelledby="notes"><h2 id="notes">Notas</h2><p>{estimate.notes}</p></section>}
              <Photos estimate={estimate} onChange={reload} />
            </div>
          </div>
          <Decide key={estimate.version + estimate.status} estimate={estimate} isCancelling={isAsked} onAsked={forget} onChange={reload} />
          {isPrinting && <PdfSheet title="Estimación en PDF" address={`/api/estimates/${id}/pdf`} gone="No encontramos esta estimación." name={[title, project?.name].filter(Boolean).join(' ')} onClose={() => setIsPrinting(false)} />}
        </>
      )}
    </Screen>
  );
}

function Figures({ estimate: { status, total_cents, subtotal_cents = 0, amortization_cents = 0, amortization_rate = '0', tax_kind }, day }: { estimate: Estimate; day: string }) {
  const { tone, icon, label } = statuses[status];
  const rate = amortizedRate({ subtotal_cents, amortization_cents, amortization_rate });
  return (
    <dl className="cc-figures">
      <div className="cc-card"><dt>Total</dt><dd><strong>{money(total_cents)}</strong><span className="cc-note cc-block">{tax_kind === 'exempt' ? 'Exento de IVA' : 'Con IVA'}</span><Badge tone={tone} icon={icon}>{label}</Badge></dd></div>
      <div className="cc-card"><dt>Trabajo ejecutado</dt><dd><strong>{money(subtotal_cents)}</strong><span className="cc-note cc-block">Sin IVA</span><span className="cc-note cc-block">{day}</span></dd></div>
      <div className="cc-card"><dt>Anticipo descontado</dt><dd><strong>{money(amortization_cents)}</strong>{amortization_cents > 0 && <span className="cc-note cc-block">{rate === undefined ? 'Última estimación' : `${toPercent(rate)}%`}</span>}</dd></div>
    </dl>
  );
}

function Work({ estimate: { items, subtotal_cents } }: { estimate: Estimate }) {
  const progress = (one: Estimate['items'][number]) => `${percentOf(one.quantity, one.budget_quantity)}%`;
  return (
    <>
      <section className="cc-card cc-list cc-only-phone" aria-labelledby="work">
        <h2 id="work">Trabajo ejecutado</h2>
        <ul aria-labelledby="work">
          {items.map((one) => <li key={one.budget_item_id}><span className="cc-grow"><strong>{one.name}</strong><small className="cc-block">{progress(one)} · {measure(one.quantity, one.unit)}</small></span>{one.total_cents !== undefined && <strong>{money(one.total_cents)}</strong>}</li>)}
        </ul>
      </section>
      <section className="cc-card cc-only-desktop">
        <DataTable
          caption="Trabajo ejecutado" rows={items} rowKey={(one) => one.budget_item_id} empty={null}
          columns={[
            { key: 'name', header: 'Concepto', total: subtotal_cents === undefined ? undefined : 'Total', cell: (one) => <strong>{one.name}</strong> },
            { key: 'progress', header: 'Avance', numeric: true, cell: progress },
            { key: 'quantity', header: 'Cantidad', numeric: true, cell: (one) => measure(one.quantity, one.unit) },
            ...(subtotal_cents !== undefined ? [{ key: 'total', header: 'Importe', numeric: true, total: money(subtotal_cents), cell: (one: Estimate['items'][number]) => money(one.total_cents) }] : []),
          ]}
        />
      </section>
    </>
  );
}

function Amounts({ estimate: { subtotal_cents = 0, amortization_cents = 0, amortization_rate = '0', tax_cents, tax_kind, tax_rate = '0', total_cents } }: { estimate: Estimate }) {
  const rate = amortizedRate({ subtotal_cents, amortization_cents, amortization_rate });
  return (
    <section className="cc-card" aria-label="Importes">
      <dl className="cc-facts">
        <div><dt>Subtotal</dt><dd>{money(subtotal_cents)}</dd></div>
        {amortization_cents > 0 && <div><dt><span className="cc-only-phone">Amortización de anticipo</span><span className="cc-only-desktop">{rate === undefined ? 'Anticipo pendiente' : `Amortización de anticipo, ${toPercent(rate)}%`}</span></dt><dd>−{money(amortization_cents)}</dd></div>}
        <div><dt>{taxOf(tax_kind, tax_rate)}</dt><dd>{money(tax_cents)}</dd></div>
        <div className="cc-facts__total"><dt>Total</dt><dd>{money(total_cents)}</dd></div>
      </dl>
    </section>
  );
}

const parties = { client: 'Cliente', contractor: 'Contratista' };
/** Who signed. A desktop has room for the drawing; a phone opens it. */
function Signatures({ estimate: { signatures, total_cents } }: { estimate: Estimate }) {
  const [seen, setSeen] = useState<Estimate['signatures'][number]>();
  if (signatures.length === 0) return null;
  return (
    <div className="cc-pair">
      {signatures.map((one) => (
        <section key={one.party} className="cc-card cc-section" aria-labelledby={one.party}>
          <div><h2 id={one.party}>{parties[one.party]}</h2><p className="cc-note">{one.signer_name} · {momentDay(one.signed_at)}</p></div>
          {total_cents !== undefined && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- a private file, with an address that ends */}
              <div className="cc-only-desktop"><img className="cc-signature__saved" loading="lazy" src={`/api/files/${one.signature_file_id}`} alt={`Firma de ${one.signer_name}`} /></div>
              <div><Button variant="tertiary" aria-label={`Ver firma de ${one.signer_name}`} onClick={() => setSeen(one)}>Ver firma</Button></div>
            </>
          )}
        </section>
      ))}
      {seen && <SignatureSheet signature={seen} onClose={() => setSeen(undefined)} />}
    </div>
  );
}

type Moment = { icon: IconName; tone: 'success' | 'neutral' | 'warning'; title: string; detail: ReactNode };
/** What already happened, in order, and what is missing. Nothing to follow while it is a draft. */
function Tracking({ estimate: { status, folio, signatures, signed_pdf_file_id, total_cents, sent_at, approved_at } }: { estimate: Estimate }) {
  if (status === 'draft' || !folio) return null;
  const [first] = signatures;
  const last = signatures.map((one) => one.signed_at).sort().at(-1);
  const moments: (Moment | false | '' | null | undefined)[] = [
    sent_at && { icon: 'upload', tone: 'neutral', title: 'Enviada', detail: momentDay(sent_at) },
    last && { icon: 'check', tone: 'success', title: signatures.length === 2 ? 'Firmada por ambas partes' : `Firmó el ${parties[first!.party].toLowerCase()}`, detail: momentDay(last) },
    signed_pdf_file_id && { icon: 'check', tone: 'success', title: 'Firmada en papel', detail: total_cents === undefined ? 'Documento guardado' : <a href={`/api/files/${signed_pdf_file_id}`} target="_blank" rel="noreferrer">Abrir documento</a> },
    (status === 'approved' || status === 'paid') && { icon: 'check', tone: 'success', title: 'Aprobada', detail: [approved_at && momentDay(approved_at), total_cents === 0 ? 'el anticipo la cubrió' : 'se creó la cuenta por cobrar'].filter(Boolean).join(' · ') },
    status === 'sent' && signatures.length < 2 && !signed_pdf_file_id && { icon: 'clock', tone: 'warning', title: 'Falta', detail: !first ? 'Firman el cliente y el contratista' : `Firma el ${parties[first.party === 'client' ? 'contractor' : 'client'].toLowerCase()}` },
  ];
  return (
    <section className="cc-card cc-list" aria-labelledby="tracking">
      <h2 id="tracking">Seguimiento</h2>
      <ul>{moments.map((one) => one && <li key={one.title}><span className={`cc-list__icon cc-tone--${one.tone}`}><Icon name={one.icon} size={24} /></span><span className="cc-grow"><strong>{one.title}</strong><small className="cc-block">{one.detail}</small></span></li>)}</ul>
    </section>
  );
}
