'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Icon, type IconName } from '@/components/ui/icon';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Row({ href, icon, title, detail }: { href: string; icon: IconName; title: string; detail: string }) {
  return (
    <li><Link href={href}><Icon name={icon} size={24} /><span><strong>{title}</strong><span className="cc-note">{detail}</span></span><Icon name="chevron" /></Link></li>
  );
}

function Crew({ id }: { id: string }) {
  const { data } = useLoad<{ employees: unknown[] }>(`/api/projects/${id}/employees`);
  const detail = !data?.employees ? 'Trabajadores de la obra' : data.employees.length === 0 ? 'Nadie asignado todavía' : counted(data.employees.length, 'persona asignada', 'personas asignadas');
  return <Row href={`/proyectos/${id}/personal`} icon="people" title="Personal" detail={detail} />;
}

function Orders({ id }: { id: string }) {
  const counts = useLoad<{ counts: { pending_approval: number; to_receive: number } }>(`/api/purchase-orders?project_id=${id}&limit=1`).data?.counts;
  return <Row href={`/proyectos/${id}/pedidos`} icon="cart" title="Pedidos" detail={counts ? counted(counts.pending_approval + counts.to_receive, 'abierto', 'abiertos') : 'Material de la obra'} />;
}

function Estimates({ id }: { id: string }) {
  const counts = useLoad<{ counts: { sent: number; approved: number; paid: number } }>(`/api/estimates?project_id=${id}&limit=1`).data?.counts;
  return <Row href={`/proyectos/${id}/estimaciones`} icon="receipt" title="Estimaciones" detail={counts ? counted(counts.sent + counts.approved + counts.paid, 'emitida', 'emitidas') : 'Cobros por avance'} />;
}

/** The rest of the project on a phone, which only has tabs for part of it. */
export function Sections({ id }: { id: string }) {
  const { role } = useMember().organization;
  return (
    <>
      <ul className="cc-links">
        {permissions['worker.read'][role] && <Crew id={id} />}
        {permissions['order.read'][role] && <Orders id={id} />}
        {permissions['estimate.read'][role] && <Estimates id={id} />}
        <Row href={`/reportes/obra?obra=${id}`} icon="chart" title="Reporte de obra" detail="PDF para el cliente" />
      </ul>
      {permissions['daily_log.read'][role] && <ul className="cc-links"><Row href={`/proyectos/${id}/fotos`} icon="camera" title="Fotos" detail="Fotos de avance" /></ul>}
    </>
  );
}
