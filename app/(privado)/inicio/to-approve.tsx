'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { useLoad } from '@/components/use-load';
import type { Matter } from '@/core/notifications/domain/attention';
import { formatMxn } from '@/core/shared/money';
import { canDecide, useDecision } from '../finanzas/[id]/decide';
import type { Detail } from '../finanzas/[id]/movement-detail';
import type { Order } from '../pedidos/order';

const headers = ['Concepto', 'Solicita', 'Obra', 'Importe con IVA', 'Acción'];

/** On a desktop an expense is decided without leaving the start. A phone opens it from what needs attention. */
export function ToApprove({ items, onDecide }: { items: Matter[]; onDecide: () => void }) {
  const [notice, setNotice] = useState<string>();
  const expenses = items.filter(({ kind }) => kind === 'approval').slice(0, 5);
  const orders = items.filter(({ kind }) => kind === 'order').slice(0, 5);
  if (expenses.length === 0 && orders.length === 0 && !notice) return null;
  return (
    // Apart, because the rule of the card would show it on a phone.
    <div className="cc-only-desktop">
      <section className="cc-card cc-work cc-work-table" aria-labelledby="to-approve">
        <div className="cc-split"><h2 id="to-approve">Por autorizar</h2></div>
        {notice && <Alert tone="success">{notice}</Alert>}
        {(expenses.length > 0 || orders.length > 0) && (
          // Not DataTable: each row loads its own record, which two of its cells and its actions share.
          <table className="cc-table">
            <caption>Por autorizar</caption>
            <thead><tr>{headers.map((one) => <th key={one} scope="col" data-numeric={one === 'Importe con IVA'}>{one}</th>)}</tr></thead>
            <tbody>
              {expenses.map((one) => <Expense key={one.id} matter={one} onDone={(text) => { setNotice(text); onDecide(); }} />)}
              {orders.map((one) => <PendingOrder key={one.id} matter={one} />)}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Expense({ matter, onDone }: { matter: Matter; onDone: (notice: string) => void }) {
  const { userId, organization: { role } } = useMember();
  // Its version, and who asks for it, come with the record.
  const { data, reload } = useLoad<Detail>(`/api/transactions/${matter.id}`);
  const { buttons, panel } = useDecision(data, { onDone, onReload: reload });
  return (
    <Row matter={matter} href={`/finanzas/${matter.id}`} author={data?.names.author}>
      {data && canDecide(data, { userId, role }) && <div className="cc-home__actions">{buttons}</div>}
      {panel}
    </Row>
  );
}

/** It opens the order, to see its materials before deciding. */
function PendingOrder({ matter }: { matter: Matter }) {
  const { data } = useLoad<Order>(`/api/purchase-orders/${matter.id}`); // who asks for it
  return (
    <Row matter={matter} href={`/pedidos/${matter.id}`} author={data?.author}>
      <Link className="cc-btn cc-btn--secondary" href={`/pedidos/${matter.id}`}>Revisar</Link>
    </Row>
  );
}

function Row({ matter: { title, project_name, amount_cents }, href, author, children }: { matter: Matter; href: string; author?: string | null; children: ReactNode }) {
  return (
    <tr aria-label={title}>
      <td><Link href={href}><strong>{title}</strong></Link></td>
      <td>{author}</td>
      <td>{project_name ?? 'Sin obra'}</td>
      <td data-numeric>{formatMxn(BigInt(amount_cents ?? 0))}</td>
      <td>{children}</td>
    </tr>
  );
}
