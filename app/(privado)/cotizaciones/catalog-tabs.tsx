'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function CatalogTabs() {
  const path = usePathname();
  return (
    <nav className="cc-tabs" aria-label="Secciones del catálogo">
      {([['Conceptos', '/cotizaciones/catalogo'], ['Plantillas', '/cotizaciones/plantillas']] as const).map(([label, href]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
    </nav>
  );
}
