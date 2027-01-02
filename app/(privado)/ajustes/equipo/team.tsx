'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { roleNames } from '@/components/navigation/modules';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { lastAccess, sentAgo } from '@/core/access/domain/last-access';
import { permissions, type Role } from '@/core/shared/permissions';
import { Invitation } from './invitation';
import { InviteForm } from './invite-form';
import { MemberForm } from './member-form';
import { SettingsTabs } from '../tabs';
import { RemoveAccess } from './remove-access';
import { RemoveTwoSteps } from './remove-two-steps';
import { plain } from '@/core/shared/text';
import { RoleTable } from './role-table';

export type TeamMember = { id: string; user_id: string | null; name: string | null; email: string; role: Role; status: 'pending' | 'active'; last_access_at: string | null; invited_at: string; expires_at: string | null; project_ids: string[]; version: number; is_me: boolean; /** Only an Admin is told. */ has_two_steps?: boolean };
export type Notice = { tone: 'success' | 'warning'; text: string };

const initials = (text: string) => text.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
const count = (people: number) => (people === 1 ? '1 persona' : `${people} personas`);

export function Team() {
  const { organization } = useMember();
  const { status, data, reload } = useLoad<{ items: TeamMember[] }>('/api/settings/team');
  const [clock] = useState(() => ({ now: new Date(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const [invited, setInvited] = useState<TeamMember>();
  const [notice, setNotice] = useState<Notice>();
  const [edited, setEdited] = useState<TeamMember>();
  const [leaving, setLeaving] = useState<TeamMember>();
  const [unlocking, setUnlocking] = useState<TeamMember>();
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<'all' | 'active' | 'pending'>('all');
  const [isInviting, setIsInviting] = useState(false);
  const canManage = Boolean(permissions['team.manage'][organization.role]);
  const done = (one: Notice) => { setInvited(undefined); setEdited(undefined); setLeaving(undefined); setUnlocking(undefined); setIsInviting(false); setNotice(one); reload(); };
  const all = data?.items ?? [];
  const items = all.filter((one) => (shown === 'all' || one.status === shown) && plain(`${one.name ?? ''} ${one.email}`).includes(plain(search.trim())));
  const people = items.filter((one) => one.status === 'active');
  const waiting = items.filter((one) => one.status === 'pending');
  const problemOf = ({ expires_at }: TeamMember) => (!expires_at ? 'Sin enviar' : new Date(expires_at) <= clock.now ? 'Vencida' : undefined);
  const state = (one: TeamMember) => <Badge tone={problemOf(one) ? 'error' : 'warning'} icon="clock">{problemOf(one) ?? 'Sin aceptar'}</Badge>;
  const seen = (one: TeamMember) => (one.is_me ? 'Ahora' : lastAccess(one.last_access_at, clock));
  const personRow = (one: TeamMember) => (
    <>
      <span className="cc-avatar" aria-hidden="true">{initials(one.name ?? one.email)}</span>
      <span><strong>{one.name ?? one.email}</strong><span className="cc-note">{roleNames[one.role]} · {one.is_me ? 'eres tú' : seen(one)}</span></span>
    </>
  );
  const invitationRow = (one: TeamMember) => (
    <>
      <span className="cc-list__icon cc-tone--warning"><Icon name="clock" size={24} /></span>
      <span><strong>{one.email}</strong><span className="cc-note">{roleNames[one.role]}{one.expires_at && ` · ${sentAgo(one.invited_at, clock)}`}</span>{state(one)}</span>
    </>
  );
  return (
    <Screen title="Equipo y permisos" subtitle={data && count(all.length)} back="/ajustes" needs="organization.read" footer={canManage && <Link className="cc-btn cc-btn--primary" href="/ajustes/equipo/invitar"><Icon name="add" />Invitar persona</Link>} action={canManage && <Button onClick={() => setIsInviting(true)}><Icon name="add" />Invitar persona</Button>}>
      <SettingsTabs />
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tu equipo" onRetry={reload} />}
      {status === undefined && <LoadingList label="Cargando tu equipo" />}
      {data && (
        <>
          <div className="cc-row">
            <TextField label="Buscar persona" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            <SelectField label="Estado" value={shown} onChange={(event) => setShown(event.target.value as typeof shown)}>
              <option value="all">Todas</option><option value="active">Activas</option><option value="pending">Sin aceptar</option>
            </SelectField>
          </div>
          {items.length === 0 && <Message title="Nadie coincide" detail="Prueba con otro nombre, correo o estado." />}
          <div className="cc-only-phone">
            {people.length > 0 && (
              <ul className="cc-links" aria-label="Personas">
                {people.map((one) => <li key={one.id}>{canManage ? <Link href={`/ajustes/equipo/${one.id}`}>{personRow(one)}<Icon name="chevron" /></Link> : <div className="cc-member">{personRow(one)}</div>}</li>)}
              </ul>
            )}
            {waiting.length > 0 && (
              <section className="cc-card cc-list" aria-label="Invitaciones">
                <h2>Invitaciones</h2>
                <ul className="cc-links">
                  {waiting.map((one) => <li key={one.id}>{canManage ? <button type="button" onClick={() => setInvited(one)}>{invitationRow(one)}<Icon name="chevron" /></button> : <div className="cc-member">{invitationRow(one)}</div>}</li>)}
                </ul>
              </section>
            )}
            <Link className="cc-btn cc-btn--tertiary" href="/ajustes/permisos">Ver qué puede hacer cada rol</Link>
          </div>
          <div className="cc-only-desktop">
            <section className="cc-card">
              <DataTable
                caption="Personas" rows={items} rowKey={(one) => one.id} empty={null}
                columns={[
                  { key: 'name', header: 'Nombre', cell: (one) => <strong>{one.status === 'pending' ? 'Invitación enviada' : (one.name ?? 'Sin nombre')}</strong> },
                  { key: 'email', header: 'Correo', cell: (one) => one.email },
                  { key: 'role', header: 'Rol', cell: (one) => roleNames[one.role] },
                  { key: 'seen', header: 'Último acceso', cell: (one) => (one.status === 'pending' ? state(one) : seen(one)) },
                  { key: 'action', header: 'Acción', cell: (one) => (one.is_me ? 'Eres tú' : canManage && one.status === 'pending' ? <Button variant="secondary" aria-label={`Reenviar la invitación de ${one.email}`} onClick={() => setInvited(one)}>Reenviar</Button> : canManage ? <Button variant="secondary" aria-label={`Editar a ${one.name ?? one.email}`} onClick={() => setEdited(one)}>Editar</Button> : '—') },
                ]}
              />
            </section>
            <RoleTable limit={organization.limits.manager_approve_limit_cents} />
          </div>
        </>
      )}
      <Invitation key={invited?.id} member={invited} onClose={() => setInvited(undefined)} onDone={done} />
      {edited && (
        <Sheet open side title="Editar persona" onClose={() => setEdited(undefined)}>
          <div className="cc-person">
            <span className="cc-avatar" aria-hidden="true">{initials(edited.name ?? edited.email)}</span>
            <p><strong>{edited.name ?? edited.email}</strong><span className="cc-note cc-block">{edited.email}</span></p>
          </div>
          <MemberForm id="member" member={edited} onDone={done} onReload={() => { setEdited(undefined); reload(); }} actions={(busy) => (
            <div className="cc-row">
              <Button variant="secondary" onClick={() => setEdited(undefined)}>Cancelar</Button>
              <Button type="submit" busy={busy}>Guardar cambios</Button>
            </div>
          )} />
          {edited.has_two_steps && <Button variant="tertiary" onClick={() => { setEdited(undefined); setUnlocking(edited); }}>Quitar los dos pasos</Button>}
          <Button variant="tertiary" onClick={() => { setEdited(undefined); setLeaving(edited); }}>Quitar acceso</Button>
        </Sheet>
      )}
      {leaving && <RemoveAccess member={leaving} team={all} onClose={() => setLeaving(undefined)} onDone={done} />}
      {unlocking && <RemoveTwoSteps member={unlocking} onClose={() => setUnlocking(undefined)} onDone={done} />}
      {isInviting && (
        <Sheet open side title="Invitar persona" onClose={() => setIsInviting(false)}>
          <InviteForm id="invite" onDone={done} actions={(busy) => (
            <div className="cc-row">
              <Button variant="secondary" onClick={() => setIsInviting(false)}>Cancelar</Button>
              <Button type="submit" busy={busy}>Invitar</Button>
            </div>
          )} />
        </Sheet>
      )}
    </Screen>
  );
}
