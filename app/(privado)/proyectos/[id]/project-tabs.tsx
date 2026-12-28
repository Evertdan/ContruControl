'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMember } from '@/components/navigation/member';
import { type Action, permissions } from '@/core/shared/permissions';

const tabs: { label: string; path: string; needs: Action }[] = [
  { label: 'Resumen', path: '', needs: 'project.read' },
  { label: 'Presupuesto', path: '/presupuesto', needs: 'project.read_costs' },
  { label: 'Gastos', path: '/gastos', needs: 'expense.read' },
  { label: 'Estimaciones', path: '/estimaciones', needs: 'estimate.read' },
  { label: 'Personal', path: '/personal', needs: 'worker.read' },
  { label: 'Bitácora', path: '/bitacora', needs: 'daily_log.read' },
  { label: 'Pedidos', path: '/pedidos', needs: 'order.read' },
  { label: 'Fotos', path: '/fotos', needs: 'daily_log.read' },
];

/** The sections of a project that this role can open. */
export function ProjectTabs({ id }: { id: string }) {
  const { organization } = useMember();
  const path = usePathname();
  const own = tabs.filter(({ needs }) => permissions[needs][organization.role]);
  if (own.length < 2) return null;
  return (
    <nav className="cc-tabs" aria-label="Secciones de la obra">
      {own.map(({ label, path: end }) => <Link key={end} href={`/proyectos/${id}${end}`} aria-current={path === `/proyectos/${id}${end}` ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
