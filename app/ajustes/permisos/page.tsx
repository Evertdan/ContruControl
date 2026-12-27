import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { describeRole, type Line } from '@/core/access/domain/describe-role';
import type { Role } from '@/core/shared/permissions';

export const metadata: Metadata = { title: 'Permisos por rol · ContruControl' };

const tabs: [slug: string, name: string, role: Role][] = [
  ['residente', 'Residente', 'resident'],
  ['gerente', 'Gerente', 'manager'],
  ['contador', 'Contador', 'accountant'],
  ['admin', 'Admin', 'admin'],
];

function Lines({ title, lines, allowed }: { title: string; lines: Line[]; allowed: boolean }) {
  return (
    <section className="cc-card cc-list" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {lines.map(({ label, note }) => (
          <li key={label}>
            <span className={`cc-list__icon cc-tone--${allowed ? 'success' : 'error'}`}>
              <Icon name={allowed ? 'check' : 'close'} />
            </span>
            <div>
              <strong>{label}</strong>
              {note && <p className="cc-note">{note}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function PermissionsPage({ searchParams }: { searchParams: Promise<{ rol?: string | string[] }> }) {
  const { rol } = await searchParams;
  const [current, , role] = tabs.find(([slug]) => slug === rol) ?? tabs[0]!;
  const { can, cannot } = describeRole(role);
  return (
    <>
      <header className="cc-topbar">
        <Link href="/ajustes/equipo" className="cc-btn cc-btn--icon" aria-label="Regresar">
          <Icon name="back" size={24} />
        </Link>
        <h1>Permisos por rol</h1>
      </header>
      <main className="cc-page cc-page--compact">
        <nav className="cc-tabs" aria-label="Rol">
          {tabs.map(([slug, name]) => (
            <Link key={slug} href={`?rol=${slug}`} replace scroll={false} aria-current={slug === current ? 'page' : undefined}>
              {name}
            </Link>
          ))}
        </nav>
        <div className="cc-columns">
          <Lines title="Puede" lines={can} allowed />
          {cannot.length > 0 && <Lines title="No puede" lines={cannot} allowed={false} />}
        </div>
      </main>
    </>
  );
}
