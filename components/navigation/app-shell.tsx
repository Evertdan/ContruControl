'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import type { Role } from '@/core/shared/permissions';
import { SyncStatus } from '../offline/sync-status';
import { Icon, type IconName } from '../ui/icon';
import { Sheet } from '../ui/sheet';
import { useCompanyChange } from './company-change';
import { LinkList } from './link-list';
import { SignOut } from './sign-out';
import { currentPlace, currentTab, keepsBar, quickActions, roleNames, sideBar, tabs, type Destination } from './modules';

export type Member = { name: string; company: string; companies?: number; role: Role; /** Notices without reading. */ unread?: number };
/** `back` is for a screen inside another: on a phone the way back and its main action (`footer`) take the place of the bars, except in a list that keeps the one below. */
type Props = { member: Member; title?: string; subtitle?: string; back?: string; /** There is no signal. */ isCut?: boolean; footer?: ReactNode; /** Beside the title of a desktop. */ action?: ReactNode; children: ReactNode };

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
const account = (companies?: number): Destination[] => [
  { label: 'Mi perfil', detail: 'Datos y firma', href: '/ajustes/perfil', icon: 'user' },
  { label: 'Cambiar de empresa', detail: !companies ? 'Entra a otra o crea una nueva' : companies === 1 ? 'Tienes 1 empresa' : `Tienes ${companies} empresas`, href: '/empresas', icon: 'building' },
  { label: 'Seguridad', detail: 'Contraseña y sesiones', href: '/ajustes/seguridad', icon: 'shield' },
  { label: 'Ayuda', detail: 'Preguntas frecuentes', href: '/ayuda', icon: 'help' },
];

function Tool({ href, label, icon }: { href: string; label: string; icon: IconName }) {
  return <Link href={href} prefetch={false} aria-label={label} className="cc-btn cc-btn--icon"><Icon name={icon} size={24} /></Link>;
}

/**
 * The frame of every private screen: a bar at the bottom of a phone, on the left of a desktop.
 * A phone shows the title in its header; a desktop, over the content.
 */
export function AppShell({ member: { name, company, companies, role, unread = 0 }, title, subtitle, back, isCut, footer, action, children }: Props) {
  const pathname = usePathname();
  useCompanyChange();
  const [open, setOpen] = useState<'actions' | 'account'>();
  const close = () => setOpen(undefined);
  const places = tabs(role);
  const link = ({ label, href, icon }: Destination, current = currentTab(role, pathname)) => (
    <Link key={href} href={href} prefetch={false} aria-current={href === current ? 'page' : undefined}><Icon name={icon} size={24} />{label}</Link>
  );
  return (
    <div className={`cc-shell${back ? ' cc-shell--inner' : ''}${keepsBar(pathname) ? ' cc-shell--list' : ''}`}>
      <a href="#contenido" className="cc-skip">Ir al contenido</a>
      <nav className="cc-side" aria-label="Principal">
        {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
        <img src="/brand/logo-horizontal-inverse.svg" alt="ContruControl" width={176} height={45} />
        {sideBar(role).map((each) => link(each, currentPlace(sideBar(role), pathname) ?? ''))}
      </nav>
      <div className="cc-shell__body">
        {isCut && <p className="cc-offline" role="status"><Icon name="cloud" size={18} />Sin conexión. Tus capturas se guardan aquí.</p>}
        <header className="cc-appbar">
          {back && <span className="cc-appbar__phone cc-appbar__back"><Tool href={back} label="Regresar" icon="back" /></span>}
          <div className="cc-appbar__phone">
            {title ? <h1>{title}</h1>
              // eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization
              : <img src="/brand/logo-horizontal.svg" alt="ContruControl" width={140} height={36} />}
            {subtitle && <p className="cc-note">{subtitle}</p>}
          </div>
          <p className="cc-appbar__desktop"><strong>{company}</strong></p>
          <span className="cc-appbar__desktop"><Tool href="/buscar" label="Buscar en todo" icon="search" /></span>
          <span className="cc-appbar__desktop"><SyncStatus /></span>
          <span className="cc-bell"><Tool href="/avisos" label={unread ? `Avisos, ${unread} sin leer` : 'Avisos'} icon="bell" />{unread > 0 && <span className="cc-bell__count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}</span>
          <button type="button" className="cc-account" aria-haspopup="dialog" onClick={() => setOpen('account')}>
            <span className="cc-hidden">Mi cuenta: {name}, {roleNames[role]}</span>
            <span className="cc-avatar cc-appbar__phone" aria-hidden="true">{initials(name)}</span>
            <span className="cc-appbar__desktop" aria-hidden="true"><strong>{name}</strong> · {roleNames[role]} <Icon name="down" size={18} /></span>
          </button>
        </header>
        <main id="contenido" tabIndex={-1} className="cc-page cc-page--compact">
          {title && (
            <div className="cc-shell__title">
              <div><h1>{title}</h1>{subtitle && <p className="cc-note">{subtitle}</p>}</div>
              {action && <div className="cc-row">{action}</div>}
            </div>
          )}
          {children}
        </main>
        {footer && <div className="cc-footer" role="region" aria-label="Acción principal">{footer}</div>}
      </div>
      <nav className="cc-tabbar" aria-label="Principal">
        {places.slice(0, 2).map((each) => link(each))}
        <button type="button" aria-haspopup="dialog" aria-label="Registrar" onClick={() => setOpen('actions')}><Icon name="add" size={28} /></button>
        {places.slice(2).map((each) => link(each))}
      </nav>
      <Sheet open={open === 'actions'} title="Registrar" onClose={close}><LinkList links={quickActions(role)} onFollow={close} /></Sheet>
      <Sheet open={open === 'account'} title="Mi cuenta" onClose={close}>
        <div className="cc-card cc-member">
          <span className="cc-avatar" aria-hidden="true">{initials(name)}</span>
          <div><strong>{name}</strong><p className="cc-note">{company} · {roleNames[role]}</p></div>
        </div>
        <LinkList links={account(companies)} onFollow={close} />
        <SignOut />
      </Sheet>
    </div>
  );
}
