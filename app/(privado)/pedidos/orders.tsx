'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { useSettled } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { type Counts, OrderList } from './order-list';

/** Of every warehouse, and of the projects that this person reaches. */
export function Orders() {
  const canCreate = Boolean(permissions['order.create'][useMember().organization.role]);
  const [search, setSearch] = useState('');
  const [counts, setCounts] = useState<Counts>();
  const waiting = [counts?.to_receive && `${counts.to_receive} por recibir`, counts?.pending_approval && `${counts.pending_approval} por autorizar`].filter(Boolean).join(' · ');
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href="/pedidos/nuevo"><Icon name="add" />Nuevo pedido</Link>;
  return (
    <Screen title="Pedidos" subtitle={waiting || 'Material para tus obras y bodegas'} needs="order.read" action={add}>
      <TextField label="Buscar por folio o proveedor" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <OrderList q={useSettled(search.trim())} onCounts={setCounts} />
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
