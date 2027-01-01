'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useMember } from '@/components/navigation/member';
import { reveal } from '@/components/ui/reveal';
import { type Action, permissions } from '@/core/shared/permissions';

/** A phone has no tab for the `extra` ones: its summary lists them. */
const tabs: { label: string; path: string; needs: Action; extra?: boolean }[] = [
  { label: 'Resumen', path: '', needs: 'project.read' },
  { label: 'Presupuesto', path: '/presupuesto', needs: 'project.read_costs' },
  { label: 'Gastos', path: '/gastos', needs: 'expense.read' },
  { label: 'Estimaciones', path: '/estimaciones', needs: 'estimate.read', extra: true },
  { label: 'Personal', path: '/personal', needs: 'worker.read', extra: true },
  { label: 'Bitácora', path: '/bitacora', needs: 'daily_log.read' },
  { label: 'Pedidos', path: '/pedidos', needs: 'order.read', extra: true },
  { label: 'Fotos', path: '/fotos', needs: 'daily_log.read', extra: true },
];

/** The sections of a project that this role can open. */
export function ProjectTabs({ id }: { id: string }) {
  const { organization } = useMember();
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // With little room the tabs scroll, and the one of this screen may be out of sight.
  useEffect(() => { nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [path]);
  const own = tabs.filter(({ needs }) => permissions[needs][organization.role]);
  if (own.length < 2) return null;
  return (
    <nav ref={nav} className="cc-tabs cc-tabs--line" onFocus={reveal} aria-label="Secciones de la obra">
      {own.map(({ label, path: end, extra }) => <Link key={end} data-extra={extra} href={`/proyectos/${id}${end}`} aria-current={path === `/proyectos/${id}${end}` ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
