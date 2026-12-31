'use client';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { useOnline } from '@/components/navigation/online';
import { momentName } from '@/components/offline/describe';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { measure } from '@/core/shared/measure';
import { canDo, type ExcessDecision, type Order, type Reception } from '../order';

type Item = Reception['items'][number];
const outcomes: Record<ExcessDecision, string> = { duplicate: 'Era la misma entrega, registrada dos veces', arrived: 'Sí llegó de más', returned: 'Se devolvió al proveedor' };
const options: Record<ExcessDecision, { label: string; effect: (isOfProject: boolean) => string }> = {
  duplicate: { label: 'Es la misma entrega, registrada dos veces', effect: (isOfProject) => `Se anula solo lo que llegó de más: no se paga${isOfProject ? ' ni se carga a la obra' : ''} y, si entró al inventario, sale. El resto de la entrega queda igual.` },
  arrived: { label: 'Sí llegó de más', effect: (isOfProject) => `Se suma a la cuenta por pagar, al precio del pedido y con su IVA${isOfProject ? ', y al costo de la obra' : ''}. Si entró al inventario, se queda.` },
  returned: { label: 'Se devolvió al proveedor', effect: (isOfProject) => `El proveedor se lo llevó: no se paga${isOfProject ? ' ni se carga a la obra' : ''} y, si entró al inventario, sale.` },
};

/** What came over the order in one line, and what somebody decided about it. */
export function Excess({ order, item, now, onChange }: { order: Order; item: Item; now: Date; onChange: () => void }) {
  const member = useMember();
  // It stays while the line is there: closing the panel after a lost answer does not make another request.
  const [id] = useState(() => crypto.randomUUID());
  const [isOpen, setIsOpen] = useState(false);
  // Once it is decided the button leaves, so whoever used it continues from the line.
  const row = useRef<HTMLLIElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) wasOpen.current = true;
    else if (wasOpen.current && item.excess_decision) { wasOpen.current = false; row.current?.focus(); }
  }, [isOpen, item.excess_decision]);
  const what = `${measure(item.excess_quantity, item.unit)} de más de ${item.product_name}`;
  const canDecide = !item.excess_decision && canDo(member, 'order.approve', order);
  return (
    <li ref={row} tabIndex={-1} className="cc-split">
      <span className="cc-grow cc-breaks">
        <strong>{what}</strong>
        <span className="cc-note cc-block">{item.excess_decision ? outcomes[item.excess_decision] : 'Falta que un gerente o un Admin decida qué pasó.'}</span>
        {item.excess_decided_at && <span className="cc-note cc-block">{item.excess_decider ?? 'Alguien que ya no está'} · {momentName(item.excess_decided_at, now)}</span>}
      </span>
      {canDecide && <Button variant="secondary" aria-label={`Decidir sobre ${what}`} aria-haspopup="dialog" onClick={() => setIsOpen(true)}>Decidir</Button>}
      {isOpen && <Decision id={id} order={order} item={item} what={what} onChange={onChange} onClose={() => setIsOpen(false)} />}
    </li>
  );
}

function Decision({ id, order, item, what, onChange, onClose }: { id: string; order: Order; item: Item; what: string; onChange: () => void; onClose: () => void }) {
  const { syncNow } = useOffline();
  const { busy, problem, send } = useSend();
  const isOnline = useOnline();
  const [answer, setAnswer] = useState<ExcessDecision>();
  const [isMissing, setIsMissing] = useState(false);
  // Somebody may have decided it meanwhile: the order says what.
  useEffect(() => { if (['INVALID_TRANSITION', 'IDEMPOTENCY_CONFLICT'].includes(problem?.code ?? '')) onChange(); }, [problem, onChange]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!answer) return setIsMissing(true);
    if (!(await send('POST', `/api/purchase-orders/${order.id}/excess`, { id, reception_item_id: item.id, answer }))) return;
    onChange();
    // The phone keeps how much was received of the order.
    syncNow();
    onClose();
  }
  return (
    <Sheet open title="Material de más" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p>{what}</p>
      {item.excess_decision ? (
        <>
          <p><strong>{outcomes[item.excess_decision]}</strong></p>
          <div className="cc-row"><Button variant="secondary" onClick={onClose}>Volver</Button></div>
        </>
      ) : (
        <form className="cc-form" onSubmit={save} noValidate>
          <fieldset className="cc-choices">
            <legend>¿Qué pasó? Se decide una sola vez.</legend>
            {(Object.keys(options) as ExcessDecision[]).map((value) => (
              <label key={value} className="cc-choice">
                <input type="radio" name="answer" checked={answer === value} onChange={() => { setAnswer(value); setIsMissing(false); }} />
                <span>{options[value].label}<span className="cc-note cc-block">{options[value].effect(Boolean(order.project_id))}</span></span>
              </label>
            ))}
            {isMissing && <p className="cc-field__error" role="alert">Elige qué pasó con el material de más.</p>}
          </fieldset>
          {!isOnline && <Alert tone="warning">Necesitas conexión para decidir.</Alert>}
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
            <Button type="submit" busy={busy} disabled={!isOnline}>Guardar decisión</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
