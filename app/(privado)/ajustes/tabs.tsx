'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const sections = [
  { label: 'Empresa', href: '/ajustes/empresa' },
  { label: 'Equipo y permisos', href: '/ajustes/equipo' },
];

/** A desktop goes from one section to another here; a phone does it from the index. */
export function SettingsTabs() {
  const path = usePathname();
  return (
    <nav className="cc-tabs cc-tabs--desktop" aria-label="Secciones de ajustes">
      {sections.map(({ label, href }) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
