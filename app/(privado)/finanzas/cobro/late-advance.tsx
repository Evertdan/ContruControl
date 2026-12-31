'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { permissions } from '@/core/shared/permissions';
import { money } from '../movement-status';
import type { LateAdvance } from './account';

const obstacles = {
  project: 'La obra no está activa, así que no se puede hacer otra estimación.',
  payments: 'Esa estimación ya tiene cobros, así que no se puede cancelar.',
  full: 'Esa estimación ya descuenta todo lo que vale.',
};

/** An advance that was collected and that no estimate returns: how to correct it. */
export function LateAdvanceNotice({ late: { estimate_id, folio, collected_cents, obstacle } }: { late: LateAdvance }) {
  const { organization: { role } } = useMember();
  const isMine = !obstacle && Boolean(permissions['estimate.review'][role]);
  return (
    <Alert tone="warning" action={isMine && <Link className="cc-btn cc-btn--tertiary" href={`/estimaciones/${estimate_id}?cancelar=1`}>Cancelar {folio}</Link>}>
      <span className="cc-block">La última estimación, {folio}, se envió sin descontar {money(collected_cents)} que ya cobraste de anticipo, sin contar el IVA. Tu cliente pagaría de más.</span>
      <span className="cc-block">{obstacle ? `${obstacles[obstacle]} Acuerda la diferencia con tu cliente.` : isMine ? 'Cancélala y hazla de nuevo: descontará el anticipo hasta donde alcance su importe.' : 'Pide a un gerente o a un Admin que la cancele para hacerla de nuevo.'}</span>
    </Alert>
  );
}
