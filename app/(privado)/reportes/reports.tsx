'use client';
import Link from 'next/link';
import { Screen } from '@/components/navigation/screen';
import { Icon, type IconName } from '@/components/ui/icon';

const reports: { label: string; detail: string; href: string; icon: IconName }[] = [
  { label: 'Resultado por obra', detail: 'Contrato, costo y utilidad estimada', href: '/reportes/flujo#results', icon: 'chart' },
  { label: 'Flujo del periodo', detail: 'Cobros contra gastos', href: '/reportes/flujo', icon: 'wallet' },
  { label: 'Por cliente', detail: 'Contratado, cobrado y saldo', href: '/reportes/clientes', icon: 'user' },
  { label: 'Avance de obra', detail: 'Para compartir con el cliente', href: '/reportes/obra', icon: 'site' },
];

export function Reports() {
  return (
    <Screen title="Reportes" needs="project.read_costs">
      <ul className="cc-links" aria-label="Reportes">
        {reports.map(({ label, detail, href, icon }) => <li key={href}><Link href={href}><span className="cc-list__icon cc-tone--dark"><Icon name={icon} size={24} /></span><span><strong>{label}</strong><small>{detail}</small></span><Icon name="chevron" /></Link></li>)}
      </ul>
    </Screen>
  );
}
