'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMember } from '@/components/navigation/member';
import { reveal } from '@/components/ui/reveal';
import { type Action, permissions } from '@/core/shared/permissions';

const sections: { href: string; label: string; needs: Action }[] = [
  { href: '/inventario', label: 'Materiales', needs: 'inventory.read' },
  { href: '/inventario/herramienta', label: 'Herramienta', needs: 'inventory.read' },
  { href: '/inventario/movimientos', label: 'Movimientos', needs: 'inventory.read' },
  { href: '/inventario/bodegas', label: 'Bodegas', needs: 'warehouse.write' },
];
export function Sections() {
  const path = usePathname();
  const { organization: { role } } = useMember();
  return (
    <nav className="cc-tabs cc-sections" onFocus={reveal} aria-label="Inventario">
      {sections.filter(({ needs }) => permissions[needs][role]).map(({ href, label }) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
