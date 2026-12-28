'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useMember } from '@/components/navigation/member';
import { roleNames } from '@/components/navigation/modules';
import { Screen } from '@/components/navigation/screen';
import { Icon, type IconName } from '@/components/ui/icon';
import { permissions } from '@/core/shared/permissions';
import { money } from '../finanzas/movement-status';
import { RoleTable } from '../ajustes/equipo/role-table';

/** Everything is in the page: it opens without a signal. */
export function Help() {
  const { organization: { role, limits } } = useMember();
  return (
    <Screen title="Ayuda" back="/menu">
      <h2>Empieza aquí</h2>
      <div className="cc-help">
        <Guide icon="file" title="Crear una cotización" detail="4 pasos">
          <ol>
            <li>Toca «Cotizar» y elige el cliente. Si es nuevo, agrégalo ahí mismo.</li>
            <li>Elige una plantilla o agrega conceptos de tu catálogo, con su cantidad.</li>
            <li>Ajusta tu utilidad, el anticipo y los días que vale el precio.</li>
            <li>Revisa cómo la verá tu cliente y compártela por WhatsApp o con su enlace.</li>
          </ol>
          <p>Tu cliente nunca ve tus costos ni tu utilidad.</p>
          {permissions['quote.create'][role] && <Link className="cc-btn cc-btn--secondary" href="/cotizaciones/nueva">Cotizar ahora</Link>}
        </Guide>
        <Guide icon="cloud" title="Trabajar sin conexión" detail="Qué se guarda y cuándo se sube">
          <p>Sin señal puedes capturar:</p>
          <ul>
            <li>Gastos con sus fotos, pase de lista y bitácora.</li>
            <li>Material que recibes, usas o trasladas.</li>
            <li>Uso y fallas de equipo.</li>
            <li>Borradores de cotización y de pedido.</li>
          </ul>
          <p>Se guarda en tu teléfono y se sube solo cuando vuelve la señal y abres la app. No borres los datos del navegador mientras haya algo pendiente.</p>
          <p>Autorizar, enviar, firmar, cerrar la prenómina y cambiar permisos necesitan conexión.</p>
          <Link className="cc-btn cc-btn--secondary" href="/pendientes">Ver lo que falta subir</Link>
        </Guide>
        <Guide icon="people" title="Invitar a tu equipo" detail="Roles y permisos">
          <p>El Admin invita desde Ajustes, Equipo. Elige el rol y, si es Gerente o Residente, sus obras. Tú eres {roleNames[role]}.</p>
          <RoleTable limit={limits.manager_approve_limit_cents} />
          {permissions['team.manage'][role] && <Link className="cc-btn cc-btn--secondary" href="/ajustes/equipo">Ir a mi equipo</Link>}
        </Guide>
        <Guide icon="wallet" title="Autorizar gastos" detail="Límites por persona">
          <p>Un gasto queda autorizado al guardarlo si lo que registraste ese día en la obra suma hasta {money(limits.auto_approve_limit_cents)}, con IVA. Si lo rebasa, queda pendiente y se avisa a quien puede autorizarlo.</p>
          <ul>
            <li>El Gerente autoriza lo de otras personas en sus obras, hasta {money(limits.manager_approve_limit_cents)}.</li>
            <li>El Admin autoriza lo demás, y lo que él registra queda autorizado.</li>
          </ul>
          <p>Fuera del Admin, nadie autoriza lo que capturó. Los pedidos usan los mismos límites, y cambiarlos no modifica lo que ya estaba registrado.</p>
          {permissions['organization.update'][role] && <Link className="cc-btn cc-btn--secondary" href="/ajustes/limites">Cambiar los límites</Link>}
        </Guide>
      </div>
    </Screen>
  );
}

function Guide({ icon, title, detail, children }: { icon: IconName; title: string; detail: string; children: ReactNode }) {
  return (
    <details className="cc-card">
      <summary><span className="cc-list__icon cc-tone--neutral"><Icon name={icon} size={24} /></span><span><strong>{title}</strong><span className="cc-note cc-block">{detail}</span></span></summary>
      <div className="cc-stack">{children}</div>
    </details>
  );
}
