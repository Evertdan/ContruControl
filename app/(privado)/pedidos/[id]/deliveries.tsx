'use client';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { measure } from '@/core/shared/measure';
import { canDo, voidedBy, type Order, type Reception } from '../order';
import { Excess } from './excess';

const said = ({ ok_quantity, damaged_quantity, missing_quantity, unit }: Reception['items'][number]) =>
  [`${measure(ok_quantity, unit)} bien`, damaged_quantity !== '0' && `${damaged_quantity} con daño`, missing_quantity !== '0' && `faltaron ${missing_quantity}`].filter(Boolean).join(' · ');

/** Everything that arrived of an order, the latest first, and the end of one whose rest will not come. */
export function Deliveries({ order, onChange }: { order: Order; onChange: () => void }) {
  const member = useMember();
  const [now] = useState(() => new Date());
  const [isClosing, setIsClosing] = useState(false);
  const { receptions, status } = order;
  const canClose = status === 'partial' && canDo(member, 'order.receive', order);
  return (
    <section className="cc-card cc-section" aria-labelledby="deliveries">
      <div className="cc-split"><h2 id="deliveries">Entregas</h2>{canClose && <Button variant="secondary" onClick={() => setIsClosing(true)}>Cerrar con faltantes</Button>}</div>
      {receptions.length === 0 && <p className="cc-note">Sin entregas aún.</p>}
      {receptions.length > 0 && <ul className="cc-stack cc-divided">{receptions.map((one) => <Delivery key={one.id} order={order} reception={one} now={now} onChange={onChange} />)}</ul>}
      {isClosing && <Close order={order} onClose={() => setIsClosing(false)} onDone={() => { setIsClosing(false); onChange(); }} />}
    </section>
  );
}

function Delivery({ order, reception, now, onChange }: { order: Order; reception: Reception; now: Date; onChange: () => void }) {
  const { received_at, receiver, needs_review, notes, items, files } = reception;
  const voided = voidedBy(reception);
  const when = momentName(received_at, now);
  const over = items.filter((one) => Number(one.excess_quantity) > 0);
  return (
    <li aria-label={`Entrega: ${when}`}>
      <strong>{when}</strong>
      <span className="cc-note cc-block">Recibió {receiver ?? 'alguien que ya no está'}</span>
      {voided && <p><strong>Anulada: se registró dos veces</strong><span className="cc-note cc-block">{voided.excess_decider ?? 'Alguien que ya no está'}{voided.excess_decided_at && ` · ${momentName(voided.excess_decided_at, now)}`}</span></p>}
      {needs_review && !voided && <Alert tone="warning">Por revisar: llegó más de lo que faltaba, o después de cerrar el pedido.</Alert>}
      <dl className="cc-facts">{items.map((one) => <div key={one.id}><dt>{one.product_name}{one.reason && <span className="cc-note cc-block">{one.reason}</span>}</dt><dd>{said(one)}</dd></div>)}</dl>
      {over.length > 0 && <ul className="cc-choices" aria-label="Material que pasó de lo pedido al llegar">{over.map((one) => <Excess key={one.id} order={order} reception={reception} item={one} now={now} onChange={onChange} />)}</ul>}
      {notes && <p>{notes}</p>}
      {files.length > 0 && (
        <ul className="cc-files">
          {files.map((file) => <li key={file.id}>{file.status === 'ready' ? <a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer">{file.name}</a> : <span>{file.name}<span className="cc-note cc-block">Todavía no termina de subir desde el teléfono de quien lo tomó.</span></span>}</li>)}
        </ul>
      )}
    </li>
  );
}

function Close({ order: { id, version, items, project_id }, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  const missing = items.filter((one) => Number(one.received_quantity) < Number(one.quantity));
  async function close() {
    if (await send('POST', `/api/purchase-orders/${id}/close`, { version, reason: reason.trim() || null })) onDone();
  }
  return (
    <Sheet open title="Cerrar con faltantes" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' ? <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      <p>Ya no se espera lo que falta de {missing.map(({ product_name }) => product_name).join(', ')}{project_id && ', y deja de contar en el presupuesto'}.</p>
      <TextAreaField label="Motivo (opcional)" rows={3} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
        <Button busy={busy} onClick={() => void close()}>Cerrar pedido</Button>
      </div>
    </Sheet>
  );
}
