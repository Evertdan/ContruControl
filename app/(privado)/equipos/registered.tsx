'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { StatePanel } from '@/components/ui/states';
import { attach, type Prepared } from '@/lib/offline/photos';

/** The expense that something of a machine left, without a price for who does not see costs. */
export type Expense = { id: string; folio: string; status: string } | null | undefined;

/** Keeps the invoice of an expense in the phone, from where it goes up like any other receipt. */
export function useInvoice() {
  const { store, syncNow } = useOffline();
  const [isLost, setIsLost] = useState(false);
  async function keep(expense: Expense, files: Prepared[]) {
    if (files.length === 0) return;
    try {
      if (!store || !expense) throw new Error('There is nowhere to keep it');
      await attach(store, expense.id, files);
      syncNow();
    } catch {
      setIsLost(true);
    }
  }
  return { isLost, keep };
}

export function Registered({ title, id, expense, isLost }: { title: string; id: string; expense: Expense; isLost: boolean }) {
  return (
    <StatePanel icon="check" title={title} detail={expense ? `Su costo quedó como el gasto ${expense.folio}${expense.status === 'pending' ? ', que espera aprobación' : ''}.` : 'La ficha del equipo ya se actualizó.'}>
      {isLost && <Alert tone="warning">Quedó registrado, pero no su factura. Agrégala desde el gasto.</Alert>}
      <Link className="cc-btn cc-btn--primary" href={`/equipos/${id}`}>Volver al equipo</Link>
    </StatePanel>
  );
}
