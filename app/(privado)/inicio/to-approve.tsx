'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { useLoad } from '@/components/use-load';
import type { Matter } from '@/core/notifications/domain/attention';
import { formatMxn } from '@/core/shared/money';
import { canDecide, useDecision } from '../finanzas/[id]/decide';
import type { Detail } from '../finanzas/[id]/movement-detail';
import type { Order } from '../pedidos/order';

/** On a desktop an expense is decided without leaving the start. A phone opens it from what needs attention. */
export function ToApprove({ items, onDecide }: { items: Matter[]; onDecide: () => void }) {
  const [notice, setNotice] = useState<string>();
  const expenses = items.filter(({ kind }) => kind === 'approval').slice(0, 5);
  const orders = items.filter(({ kind }) => kind === 'order').slice(0, 5);
  if (expenses.length === 0 && orders.length === 0 && !notice) return null;
  return (
    <section className="cc-card cc-section cc-only-desktop" aria-labelledby="to-approve">
      <h2 id="to-approve">Por autorizar</h2>
      {notice && <Alert tone="success">{notice}</Alert>}
      <ul className="cc-stack cc-divided">
        {expenses.map((one) => <Expense key={one.id} matter={one} onDone={(text) => { setNotice(text); onDecide(); }} />)}
        {orders.map((one) => <PendingOrder key={one.id} matter={one} />)}
      </ul>
    </section>
  );
}

function Expense({ matter, onDone }: { matter: Matter; onDone: (notice: string) => void }) {
  const { userId, organization: { role } } = useMember();
  // Its version, and who asks for it, come with the record.
  const { data, reload } = useLoad<Detail>(`/api/transactions/${matter.id}`);
  const { buttons, panel } = useDecision(data, { onDone, onReload: reload });
  return (
    <li aria-label={matter.title}>
      <div className="cc-split">
        <div><Link href={`/finanzas/${matter.id}`}><strong>{matter.title}</strong></Link><span className="cc-note cc-block">{[data?.names.author, matter.project_name ?? 'Sin obra'].filter(Boolean).join(' · ')}</span></div>
        <div className="cc-row"><strong>{formatMxn(BigInt(matter.amount_cents ?? 0))}</strong>{data && canDecide(data, { userId, role }) && buttons}</div>
      </div>
      {panel}
    </li>
  );
}

/** It opens the order, to see its materials before deciding. */
function PendingOrder({ matter }: { matter: Matter }) {
  const { data } = useLoad<Order>(`/api/purchase-orders/${matter.id}`); // who asks for it
  return (
    <li aria-label={matter.title} className="cc-split">
      <div><Link href={`/pedidos/${matter.id}`}><strong>{matter.title}</strong></Link><span className="cc-note cc-block">{[data?.author, matter.project_name ?? 'Sin obra'].filter(Boolean).join(' · ')}</span></div>
      <strong>{formatMxn(BigInt(matter.amount_cents ?? 0))}</strong>
    </li>
  );
}
