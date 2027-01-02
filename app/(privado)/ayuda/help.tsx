'use client';
import Link from 'next/link';
import { isValidElement, type ReactNode, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { roleNames } from '@/components/navigation/modules';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Message } from '@/components/ui/states';
import { permissions } from '@/core/shared/permissions';
import { plain } from '@/core/shared/text';
import { money } from '../finanzas/movement-status';
import { RoleTable } from '../ajustes/equipo/role-table';

/** The words that a topic says, to search in them. */
const wordsOf = (node: ReactNode): string => {
  if (Array.isArray(node)) return node.map(wordsOf).join(' ');
  if (isValidElement<{ children?: ReactNode }>(node)) return wordsOf(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
};

/** Everything is in the page: it opens without a signal. */
export function Help() {
  const { organization: { role, limits } } = useMember();
  const [asked, setAsked] = useState('');
  const canQuote = Boolean(permissions['quote.create'][role]);
  const drafts = canQuote ? 'Borradores de cotización y de pedido.' : permissions['order.create'][role] && 'Borradores de pedido.';
  const guides = [
    <Guide key="quote" icon="file" title="Crear una cotización" detail="4 pasos">
      {!canQuote && <p>Las cotizaciones las crea el Admin o el Gerente.</p>}
      {canQuote && <ol>
        <li>Toca «Cotizar» y elige el cliente. Si es nuevo, agrégalo ahí mismo.</li>
        <li>Elige una plantilla o agrega conceptos de tu catálogo, con su cantidad.</li>
        <li>Ajusta tu utilidad, el anticipo y los días que vale el precio.</li>
        <li>Revisa cómo la verá tu cliente y compártela por WhatsApp o con su enlace.</li>
      </ol>}
      <p>Tu cliente nunca ve tus costos ni tu utilidad.</p>
      {canQuote && <Link className="cc-btn cc-btn--secondary" href="/cotizaciones/nueva">Cotizar ahora</Link>}
    </Guide>,
    <Guide key="offline" icon="cloud" title="Trabajar sin conexión" detail="Qué se guarda y cuándo se sube">
      <p>Sin señal puedes capturar:</p>
      <ul>
        <li>Gastos con sus fotos, pase de lista y bitácora.</li>
        <li>Material que recibes, usas o trasladas.</li>
        <li>Uso y fallas de equipo.</li>
        {drafts && <li>{drafts}</li>}
      </ul>
      <p>Se guarda en tu teléfono y se sube solo cuando vuelve la señal y abres la app. No borres los datos del navegador mientras haya algo pendiente.</p>
      <p>Autorizar, enviar, firmar, cerrar la prenómina y cambiar permisos necesitan conexión.</p>
      <Link className="cc-btn cc-btn--secondary" href="/pendientes">Ver lo que falta subir</Link>
    </Guide>,
    <Guide key="team" icon="people" title="Invitar a tu equipo" detail="Roles y permisos" words={`Qué puede hacer cada rol ${Object.values(roleNames).join(' ')}`}>
      <p>El Admin invita desde Ajustes, Equipo. Elige el rol y, si es Gerente o Residente, sus obras. Tú eres {roleNames[role]}.</p>
      <RoleTable limit={limits.manager_approve_limit_cents} />
      {permissions['team.manage'][role] && <Link className="cc-btn cc-btn--secondary" href="/ajustes/equipo">Ir a mi equipo</Link>}
    </Guide>,
    <Guide key="expenses" icon="wallet" title="Autorizar gastos" detail="Límites por persona">
      <p>Un gasto queda autorizado al guardarlo si suma hasta {money(limits.auto_approve_limit_cents)}, con IVA, junto con lo que registraste en la obra ese mismo día o con esa misma fecha. Lo que guardas sin señal cuenta el día en que llega. Si rebasa el límite, queda pendiente y se avisa a quien puede autorizarlo.</p>
      <ul>
        <li>El Gerente autoriza lo de otras personas en sus obras, hasta {money(limits.manager_approve_limit_cents)}.</li>
        <li>El Admin autoriza lo demás, y lo que él registra queda autorizado.</li>
      </ul>
      <p>Fuera del Admin, nadie autoriza lo que capturó. Los pedidos usan los mismos límites, y cambiarlos no modifica lo que ya estaba registrado.</p>
      {permissions['organization.update'][role] && <Link className="cc-btn cc-btn--secondary" href="/ajustes/limites">Cambiar los límites</Link>}
    </Guide>,
  ];
  const found = guides.filter(({ props }) => plain(`${props.title} ${props.detail} ${wordsOf(props.children)} ${props.words ?? ''}`).includes(plain(asked.trim())));
  return (
    <Screen title="Ayuda" back="/menu">
      <div className="cc-search">
        <TextField label="¿Qué necesitas?" placeholder="¿Qué necesitas?" type="search" autoComplete="off" value={asked} onChange={(event) => setAsked(event.target.value)} />
      </div>
      <div className="cc-help-drawing" />
      {found.length > 0 ? <section className="cc-card cc-help"><h2>Empieza aquí</h2>{found}</section> : <div role="status"><Message title="No encontramos ese tema" detail="Escribe otra palabra." /></div>}
    </Screen>
  );
}

/** `words`: what a part that is drawn apart says, to find it too. */
function Guide({ icon, title, detail, children }: { icon: IconName; title: string; detail: string; words?: string; children: ReactNode }) {
  return (
    <details>
      <summary><span className="cc-list__icon cc-tone--neutral"><Icon name={icon} size={24} /></span><span><strong>{title}</strong><span className="cc-note cc-block">{detail}</span></span></summary>
      <div className="cc-stack">{children}</div>
    </details>
  );
}
