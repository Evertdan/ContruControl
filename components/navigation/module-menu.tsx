import Link from 'next/link';
import type { Role } from '@/core/shared/permissions';
import { InstallLink } from '../install-app';
import { Icon } from '../ui/icon';
import { LinkList } from './link-list';
import { menu } from './modules';

/** "Más": the modules that the role can open and do not fit in the bar. */
export function ModuleMenu({ role, pending }: { role: Role; pending: number }) {
  return (
    <>
      <ul className="cc-modules">
        {menu(role).map(({ label, href, icon }) => (
          <li key={href}><Link href={href} prefetch={false}><span><Icon name={icon} size={24} /></span>{label}</Link></li>
        ))}
      </ul>
      <LinkList links={[{ label: 'Pendientes de subir', detail: pending === 1 ? '1 registro' : `${pending} registros`, href: '/pendientes', icon: 'sync', tone: pending > 0 ? 'warning' : 'neutral' }]} />
      <LinkList links={[{ label: 'Ayuda', detail: 'Guías y preguntas frecuentes', href: '/ayuda', icon: 'help' }]} />
      <InstallLink />
    </>
  );
}
