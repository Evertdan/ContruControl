'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMember } from '@/components/navigation/member';
import { reveal } from '@/components/ui/reveal';
import { type Action, permissions } from '@/core/shared/permissions';

const sections: { label: string; href: string; isForAll?: boolean; needs?: Action }[] = [
  { label: 'Empresa', href: '/ajustes/empresa' },
  { label: 'Equipo y permisos', href: '/ajustes/equipo' },
  { label: 'Límites', href: '/ajustes/limites' },
  { label: 'Jornada', href: '/ajustes/jornada' },
  { label: 'Plan y pago', href: '/ajustes/plan' },
  { label: 'Datos y cierre', href: '/ajustes/cuenta', needs: 'organization.export' },
  { label: 'Notificaciones', href: '/ajustes/avisos', isForAll: true },
  { label: 'Mi perfil', href: '/ajustes/perfil', isForAll: true },
];

/** A desktop goes from one section to another here; a phone does it from the index. */
export function SettingsTabs() {
  const path = usePathname();
  const { role } = useMember().organization;
  return (
    <nav className="cc-tabs cc-tabs--desktop" onFocus={reveal} aria-label="Secciones de ajustes">
      {sections.filter(({ isForAll, needs = 'organization.read' }) => isForAll || permissions[needs][role]).map(({ label, href }) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
