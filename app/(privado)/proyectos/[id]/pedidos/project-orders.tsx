'use client';
import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { OrderList } from '../../../pedidos/order-list';
import { ProjectTabs } from '../project-tabs';

export function ProjectOrders({ id }: { id: string }) {
  const project = useLoad<{ name: string; status: string }>(`/api/projects/${id}`).data;
  // Nobody orders for a project that is stopped.
  const canCreate = Boolean(permissions['order.create'][useMember().organization.role]) && project?.status === 'active';
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href={`/pedidos/nuevo?obra=${id}`}><Icon name="add" />Nuevo pedido</Link>;
  return (
    <Screen title={project?.name ?? 'Obra'} back={`/proyectos/${id}`} needs="order.read" action={add}>
      <ProjectTabs id={id} />
      <OrderList projectId={id} />
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
