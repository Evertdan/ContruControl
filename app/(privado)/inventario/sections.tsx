'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const sections = [['/inventario', 'Materiales'], ['/inventario/movimientos', 'Movimientos']] as const;
export function Sections() {
  const path = usePathname();
  return <nav className="cc-tabs" aria-label="Inventario">{sections.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}</nav>;
}
