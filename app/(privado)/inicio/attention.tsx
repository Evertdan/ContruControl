import Link from 'next/link';
import { Badge, type Tone } from '@/components/ui/badge';
import { Icon, type IconName } from '@/components/ui/icon';
import { describeMatter, type Matter } from '@/core/notifications/domain/attention';
import { daysBetween } from '@/core/shared/dates';

const looks: Record<Matter['kind'], { icon: IconName; href: (one: Matter) => string }> = {
  receivable: { icon: 'clock', href: ({ id }) => `/finanzas/cobro/${id}` },
  budget: { icon: 'chart', href: ({ id, project_id }) => `/proyectos/${project_id}/presupuesto/${id}` },
  progress: { icon: 'chart', href: ({ id }) => `/proyectos/${id}` },
  attendance: { icon: 'people', href: ({ id }) => `/personal/lista?obra=${id}` },
  approval: { icon: 'check', href: ({ id }) => `/finanzas/${id}` },
  correction: { icon: 'wallet', href: ({ id }) => `/finanzas/${id}` },
  order: { icon: 'cart', href: ({ id }) => `/pedidos/${id}` },
  stock: { icon: 'box', href: ({ id }) => `/inventario/${id}` },
  low: { icon: 'box', href: ({ id }) => `/inventario/${id}` },
  failure: { icon: 'machine', href: ({ id }) => `/equipos/${id}` },
  maintenance: { icon: 'machine', href: ({ id }) => `/equipos/${id}` },
};
const severities: Record<Matter['severity'], { tone: Tone; icon: IconName; label: string }> = {
  critical: { tone: 'error', icon: 'warning', label: 'Crítico' }, warning: { tone: 'warning', icon: 'warning', label: 'Advertencia' }, info: { tone: 'info', icon: 'clock', label: 'Aviso' },
};
const days = (count: number) => (count === 1 ? '1 día' : `${count} días`);

/** On this screen the days that are left say more than the date. */
function titleOf(one: Matter, today: string): string {
  if (one.kind !== 'receivable' || !one.date) return describeMatter(one, today).title;
  const left = daysBetween(today, one.date);
  return left < 0 ? `Cobro vencido hace ${days(-left)}` : left === 0 ? 'Cobro vence hoy' : `Cobro vence en ${days(left)}`;
}

/** What cannot wait, the most serious first, and each one leads to its record. */
export function Attention({ attention: { count, items }, today, className = '' }: { attention: { count: number; items: Matter[] }; today: string; className?: string }) {
  return (
    <section className={`cc-card cc-list ${className}`} aria-labelledby="attention">
      <h2 id="attention">Requiere tu atención</h2>
      {items.length === 0 && <p className="cc-list__empty">Todo está al día.</p>}
      {items.length > 0 && (
        <ul className="cc-links">
          {items.map((one) => {
            const { icon, href } = looks[one.kind];
            const { tone, icon: sign, label } = severities[one.severity];
            return (
              <li key={`${one.kind} ${one.id}`}>
                <Link href={href(one)} prefetch={false}>
                  <span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} size={24} /></span>
                  <span><strong>{titleOf(one, today)}</strong><span className="cc-note cc-block">{describeMatter(one, today).body}</span><Badge tone={tone} icon={sign}>{label}</Badge></span>
                  <Icon name="chevron" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {count > items.length && <p className="cc-list__empty">Y {count - items.length} más. Atiende estos primero.</p>}
    </section>
  );
}
