'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { useOnline } from '@/components/navigation/online';
import { momentName } from '@/components/offline/describe';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { measure } from '@/core/shared/measure';
import { dec, decimalText } from '@/core/shared/money';
import { canDo, fitting, voidedBy, type ExcessDecision, type Order, type Reception } from '../order';
import { useFocusOnceDone } from './use-focus-once-done';

type Item = Reception['items'][number];
const outcomes: Record<ExcessDecision, string> = { duplicate: 'Era la misma entrega, registrada dos veces', arrived: 'Sí llegó de más', returned: 'Se devolvió al proveedor' };
const options: Record<ExcessDecision, { label: string; effect: (isOfProject: boolean) => string }> = {
  duplicate: { label: 'Es la misma entrega, registrada dos veces', effect: (isOfProject) => `Se anula esta entrega completa: no se paga${isOfProject ? ' ni se carga a la obra' : ''} y, si entró al inventario, sale.` },
  arrived: { label: 'Sí llegó de más', effect: (isOfProject) => `Se suma a la cuenta por pagar, al precio del pedido y con su IVA${isOfProject ? ', y al costo de la obra' : ''}. Si entró al inventario, se queda.` },
  returned: { label: 'Se devolvió al proveedor', effect: (isOfProject) => `El proveedor se lo llevó: no se paga${isOfProject ? ' ni se carga a la obra' : ''} y, si entró al inventario, sale.` },
};

const isElsewhere = ({ receptions }: Order, { id }: Reception, { order_item_id }: Item) =>
  receptions.some((one) => one.id !== id && !voidedBy(one) && one.items.some((line) => line.order_item_id === order_item_id && Number(line.ok_quantity) > 0));

/** What it is and what became of it. After another delivery is voided, all of it or a part may fit in the order. */
function describe(order: Order, reception: Reception, item: Item) {
  const { excess_decision: decision, excess_quantity, unit } = item;
  const isVoided = Boolean(voidedBy(reception));
  const fits = isVoided ? '0' : fitting(order, item);
  const over = decimalText(dec(excess_quantity) - dec(fits));
  const share = fits === '0' || decision === 'returned' ? undefined
    : over === '0' ? (decision ? 'Cabe en el pedido: se paga como lo demás.' : 'Cabe en el pedido.')
    : `${measure(fits, unit)} ${fits === '1' ? 'cabe' : 'caben'} en el pedido y ${measure(over, unit)} ${over === '1' ? 'va' : 'van'} de más.`;
  const outcome = !decision || (isVoided && decision !== 'duplicate') ? undefined : decision !== 'arrived' || !share ? outcomes[decision] : over === '0' ? undefined : 'Sí llegó';
  return { isVoided, what: `${measure(excess_quantity, unit)} de ${fits === '0' ? 'más de ' : ''}${item.product_name}`, share, outcome };
}

/** Why it cannot be the same delivery, as far as the order says. The server decides. */
function whyNotRepeated(order: Order, reception: Reception, item: Item): string | undefined {
  if (reception.items.some((one) => one.excess_decision)) return 'Ya se decidió sobre otro material de esta entrega. No se puede anular completa.';
  return isElsewhere(order, reception, item) ? undefined : 'No hay otra entrega de este material que pueda estar repetida.';
}

/** What came over the order in one line, and what somebody decided about it. */
export function Excess({ order, reception, item, now, onChange }: { order: Order; reception: Reception; item: Item; now: Date; onChange: () => void }) {
  const member = useMember();
  // It stays while the line is there: closing the panel after a lost answer does not make another request.
  const [id] = useState(() => crypto.randomUUID());
  const [isOpen, setIsOpen] = useState(false);
  const row = useFocusOnceDone<HTMLLIElement>(isOpen, Boolean(item.excess_decision));
  const { isVoided, what, share, outcome } = describe(order, reception, item);
  const canDecide = !item.excess_decision && !isVoided && canDo(member, 'order.approve', order);
  return (
    <li ref={row} tabIndex={-1} className="cc-split">
      <span className="cc-grow cc-breaks">
        <strong>{what}</strong>
        {share && <span className="cc-note cc-block">{share}</span>}
        {(outcome || (!item.excess_decision && !isVoided)) && <span className="cc-note cc-block">{outcome ?? 'Falta que un gerente o un Admin decida qué pasó.'}</span>}
        {/* The delivery already says who voided it. */}
        {item.excess_decided_at && !isVoided && <span className="cc-note cc-block">{item.excess_decider ?? 'Alguien que ya no está'} · {momentName(item.excess_decided_at, now)}</span>}
      </span>
      {canDecide && <Button variant="secondary" aria-label={`Decidir sobre ${what}`} aria-haspopup="dialog" onClick={() => setIsOpen(true)}>Decidir</Button>}
      {isOpen && <Decision id={id} order={order} reception={reception} item={item} onChange={onChange} onClose={() => setIsOpen(false)} />}
    </li>
  );
}

function Decision({ id, order, reception, item, onChange, onClose }: { id: string; order: Order; reception: Reception; item: Item; onChange: () => void; onClose: () => void }) {
  const { isVoided, what, share, outcome } = describe(order, reception, item);
  const blocked = whyNotRepeated(order, reception, item);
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
    <Sheet open title={share ? 'Material por decidir' : 'Material de más'} onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p>{what}{share && <span className="cc-note cc-block">{share}</span>}</p>
      {item.excess_decision || isVoided ? (
        <>
          {outcome && <p><strong>{outcome}</strong></p>}
          <div className="cc-row"><Button variant="secondary" onClick={onClose}>Volver</Button></div>
        </>
      ) : (
        <form className="cc-form" onSubmit={save} noValidate>
          <fieldset className="cc-choices">
            <legend>¿Qué pasó? Se decide una sola vez.</legend>
            {(Object.keys(options) as ExcessDecision[]).map((value) => ({ value, why: value === 'duplicate' ? blocked : undefined })).map(({ value, why }) => (
              <label key={value} className="cc-choice">
                <input type="radio" name="answer" disabled={Boolean(why)} checked={answer === value && !why} onChange={() => { setAnswer(value); setIsMissing(false); }} />
                <span>{value === 'arrived' && share ? 'Sí llegó' : options[value].label}<span className="cc-note cc-block">{why ?? options[value].effect(Boolean(order.project_id))}</span></span>
              </label>
            ))}
            {isMissing && <p className="cc-field__error" role="alert">Elige qué pasó con {share ? 'este material' : 'el material de más'}.</p>}
          </fieldset>
          {answer === 'duplicate' && !blocked && <Voided order={order} reception={reception} />}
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

/** Whether another delivery that waits fits whole once this one is voided. Its account may be cancelled, which only the server knows. */
function willCharge(order: Order, { id }: Reception): boolean {
  const rest = { ...order, receptions: order.receptions.filter((one) => one.id !== id && !voidedBy(one)) };
  return rest.receptions.map(({ items }) => items.filter((one) => !one.excess_decision && Number(one.excess_quantity) > 0))
    .some((waiting) => waiting.length > 0 && waiting.every((one) => fitting(rest, one) === one.excess_quantity));
}

export const WillCharge = ({ order, reception }: { order: Order; reception: Reception }) =>
  willCharge(order, reception) && <Alert tone="warning">Lo que otras entregas traían de más y ahora quepa en el pedido se cobra.</Alert>;

/** Everything that leaves with the delivery, not only what came over the order. */
function Voided({ order, reception }: { order: Order; reception: Reception }) {
  const lines = reception.items.filter((one) => Number(one.ok_quantity) > 0 || Number(one.damaged_quantity) > 0);
  return (
    <>
      <div>
        <strong id="voided">Se anula:</strong>
        <ul aria-labelledby="voided">{lines.map((one) => <li key={one.id}>{measure(one.ok_quantity, one.unit)} de {one.product_name}{one.damaged_quantity !== '0' && ` y ${one.damaged_quantity} con daño`}</li>)}</ul>
      </div>
      {lines.filter((one) => !isElsewhere(order, reception, one)).map((one) => <Alert key={one.id} tone="warning">{one.product_name} no aparece en otra entrega. También se anula.</Alert>)}
      <WillCharge order={order} reception={reception} />
    </>
  );
}
