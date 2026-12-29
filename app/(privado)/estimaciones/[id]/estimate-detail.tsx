'use client';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { percentOf } from '@/core/estimates/domain/progress';
import { formatDay } from '@/core/shared/dates';
import { toPercent } from '@/core/shared/percent';
import { type Estimate, money, statuses } from '../estimate';
import { CollectLink, Decide } from './decide';
import { Photos } from './photos';
import { SignatureSheet } from './signature-sheet';

/** What was built, what it is worth and what the client answered. A resident sees no amount. */
export function EstimateDetail({ id }: { id: string }) {
  const { status, data: estimate, reload } = useLoad<Estimate>(`/api/estimates/${id}`);
  const project = useLoad<{ name: string }>(estimate ? `/api/projects/${estimate.project_id}` : '/api/me').data;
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
  return (
    <Screen title={title} subtitle={estimate && project?.name} back="/estimaciones" needs="estimate.read" action={action}>
      {status === undefined && <LoadingList label="Cargando la estimación" />}
      {status === 404 && <Message title="No encontramos esta estimación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !estimate && <LoadProblem status={status} title="No pudimos cargar la estimación" onRetry={reload} />}
      {estimate && (
        <>
          <section className="cc-card cc-hero" aria-label="Estado">
            <Badge tone={statuses[estimate.status].tone} icon={statuses[estimate.status].icon}>{statuses[estimate.status].label}</Badge>
            {seesMoney && <p><strong className="cc-amount">{money(estimate.total_cents)}</strong></p>}
            <p className="cc-note">{estimate.status === 'approved' ? `Vence el ${formatDay(estimate.due_date)}` : `Emitida el ${formatDay(estimate.issue_date)}`}</p>
            {estimate.status_reason && <p>Motivo: {estimate.status_reason}</p>}
          </section>
          <div className="cc-company">
            <div className="cc-company__main">
              <section className="cc-card">
                <DataTable
                  caption="Trabajo ejecutado" rows={estimate.items} rowKey={(one) => one.budget_item_id} empty={null}
                  columns={[
                    { key: 'name', header: 'Concepto', cell: (one) => <strong>{one.name}</strong> },
                    { key: 'progress', header: 'Avance', numeric: true, cell: (one) => `${percentOf(one.quantity, one.budget_quantity)}%` },
                    { key: 'quantity', header: 'Cantidad', numeric: true, cell: (one) => `${one.quantity} ${one.unit}` },
                    ...(seesMoney ? [{ key: 'total', header: 'Importe', numeric: true, cell: (one: Estimate['items'][number]) => money(one.total_cents) }] : []),
                  ]}
                />
              </section>
              {estimate.notes && <section className="cc-card" aria-labelledby="notes"><h2 id="notes">Notas</h2><p>{estimate.notes}</p></section>}
              <Photos estimate={estimate} onChange={reload} />
            </div>
            <div className="cc-stack">
              {seesMoney && <Amounts estimate={estimate} />}
              <Tracking estimate={estimate} />
            </div>
          </div>
          <Decide key={estimate.version + estimate.status} estimate={estimate} onChange={reload} />
          {seesMoney && <div className="cc-only-phone"><div className="cc-row"><Button variant="secondary" onClick={print}>Compartir PDF</Button></div></div>}
          {isPrinting && <PdfSheet title="Estimación en PDF" address={`/api/estimates/${id}/pdf`} gone="No encontramos esta estimación." name={[title, project?.name].filter(Boolean).join(' ')} onClose={() => setIsPrinting(false)} />}
        </>
      )}
    </Screen>
  );
}

function Amounts({ estimate: { subtotal_cents, amortization_cents = 0, amortization_rate = '0', tax_cents, tax_rate = '0', total_cents } }: { estimate: Estimate }) {
  return (
    <section className="cc-card" aria-label="Importes">
      <dl className="cc-facts">
        <div><dt>Subtotal</dt><dd>{money(subtotal_cents)}</dd></div>
        {amortization_cents > 0 && <div><dt>Amortización de anticipo, {toPercent(amortization_rate)}%</dt><dd>−{money(amortization_cents)}</dd></div>}
        <div><dt>IVA {toPercent(tax_rate)}%</dt><dd>{money(tax_cents)}</dd></div>
        <div className="cc-facts__total"><dt>Total</dt><dd>{money(total_cents)}</dd></div>
      </dl>
    </section>
  );
}

const parties = { client: 'el cliente', contractor: 'el contratista' };
/** What already happened, in order. Nothing to follow while it is a draft. */
function Tracking({ estimate: { status, folio, signatures, signed_pdf_file_id, total_cents } }: { estimate: Estimate }) {
  const [now] = useState(() => new Date());
  const [seen, setSeen] = useState<Estimate['signatures'][number]>();
  if (status === 'draft' || !folio) return null;
  const isApproved = status === 'approved' || status === 'paid';
  return (
    <section className="cc-card" aria-labelledby="tracking">
      <h2 id="tracking">Seguimiento</h2>
      <dl className="cc-facts">
        {signatures.map((one) => <div key={one.party}><dt>Firmó {parties[one.party]}<span className="cc-note cc-block">{one.signer_name}</span></dt><dd>{momentName(one.signed_at, now)}{total_cents !== undefined && <Button variant="tertiary" aria-label={`Ver firma de ${one.signer_name}`} onClick={() => setSeen(one)}>Ver firma</Button>}</dd></div>)}
        {signed_pdf_file_id && <div><dt>Firmada en papel</dt><dd>{total_cents === undefined ? 'Documento guardado' : <a href={`/api/files/${signed_pdf_file_id}`} target="_blank" rel="noreferrer">Abrir documento</a>}</dd></div>}
        {isApproved && <div><dt>Aprobada</dt><dd>{total_cents === 0 ? 'El anticipo la cubrió' : 'Se creó la cuenta por cobrar'}</dd></div>}
        {status === 'sent' && signatures.length < 2 && !signed_pdf_file_id && <div><dt>Falta</dt><dd>{signatures.length === 0 ? 'Firman el cliente y el contratista' : `Firma ${parties[signatures[0]!.party === 'client' ? 'contractor' : 'client']}`}</dd></div>}
      </dl>
      {seen && <SignatureSheet signature={seen} onClose={() => setSeen(undefined)} />}
    </section>
  );
}
