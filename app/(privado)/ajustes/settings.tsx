'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { roleNames } from '@/components/navigation/modules';
import { Screen } from '@/components/navigation/screen';
import { SignOut } from '@/components/navigation/sign-out';
import { Icon, type IconName } from '@/components/ui/icon';
import { permissions } from '@/core/shared/permissions';

// Each section enters with the story that builds it.
const sections: { label: string; detail: string; href: string; icon: IconName; isForAll?: boolean }[] = [
  { label: 'Empresa y documentos', detail: 'RFC, impuestos y textos del PDF', href: '/ajustes/empresa', icon: 'building' },
  { label: 'Equipo y permisos', detail: 'Quién entra y qué puede hacer', href: '/ajustes/equipo', icon: 'people' },
  { label: 'Límites de autorización', detail: 'Desde qué monto se autoriza un gasto', href: '/ajustes/limites', icon: 'check' },
  { label: 'Jornada y descanso', detail: 'Horas de cada día y zona del salario', href: '/ajustes/jornada', icon: 'tasks' },
  { label: 'Plan y pago', detail: 'Tu prueba, tus límites y los planes', href: '/ajustes/plan', icon: 'wallet' },
  { label: 'Actividad', detail: 'Quién hizo qué', href: '/ajustes/actividad', icon: 'clock', isForAll: true },
  { label: 'Mi perfil', detail: 'Datos, foto y firma', href: '/ajustes/perfil', icon: 'user', isForAll: true },
  { label: 'Notificaciones', detail: 'Qué avisos recibes y dónde', href: '/ajustes/avisos', icon: 'bell', isForAll: true },
  { label: 'Seguridad', detail: 'Contraseña, dos pasos y sesiones', href: '/ajustes/seguridad', icon: 'shield', isForAll: true },
];

export function Settings() {
  const { name, organization } = useMember();
  const seesCompany = Boolean(permissions['organization.read'][organization.role]);
  return (
    <Screen title="Ajustes" subtitle={organization.name} back="/inicio">
      <dl className="cc-card cc-facts">
        <div><dt>{name || 'Tu cuenta'}</dt><dd>{roleNames[organization.role]}</dd></div>
      </dl>
      <ul className="cc-links" aria-label="Secciones">
        {sections.filter(({ isForAll }) => isForAll || seesCompany).map(({ label, detail, href, icon }) => <li key={href}><Link href={href}><Icon name={icon} /><span><strong>{label}</strong><small>{detail}</small></span><Icon name="chevron" /></Link></li>)}
      </ul>
      <SignOut />
    </Screen>
  );
}
