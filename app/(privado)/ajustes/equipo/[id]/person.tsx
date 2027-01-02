'use client';
import Link from 'next/link';
import { useState } from 'react';
import { roleNames } from '@/components/navigation/modules';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { lastAccess } from '@/core/access/domain/last-access';
import { MemberForm } from '../member-form';
import { RemoveAccess } from '../remove-access';
import { RemoveTwoSteps } from '../remove-two-steps';
import type { Notice, TeamMember } from '../team';

/** One person of the team on a phone. A desktop also has it in a panel of the team. */
export function Person({ id }: { id: string }) {
  const { status, data, reload } = useLoad<{ items: TeamMember[] }>('/api/settings/team');
  const [notice, setNotice] = useState<Notice>();
  const [isLeaving, setIsLeaving] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [clock] = useState(() => ({ now: new Date(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const member = data?.items.find((one) => one.id === id && one.status === 'active');
  const canEdit = member && !member.is_me;
  return (
    <Screen title={member?.name ?? 'Persona del equipo'} subtitle={member && roleNames[member.role]} back="/ajustes/equipo" needs="team.manage" footer={canEdit && <Button type="submit" form="member">Guardar cambios</Button>}>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {status === undefined && <LoadingList label="Cargando a la persona" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar a esta persona" onRetry={reload} />}
      {data && !member && <Message title="Esta persona ya no está en tu equipo" detail="Vuelve al equipo para ver quién sigue." />}
      {member && (
        <>
          <dl className="cc-card cc-facts">
            <div><dt>Correo</dt><dd>{member.email}</dd></div>
            <div><dt>Último acceso</dt><dd>{member.is_me ? 'Ahora' : lastAccess(member.last_access_at, clock)}</dd></div>
          </dl>
          {isLeaving && <RemoveAccess member={member} team={data!.items} onClose={() => setIsLeaving(false)} onDone={(done) => { setIsLeaving(false); setNotice(done); reload(); }} />}
          {isUnlocking && <RemoveTwoSteps member={member} onClose={() => setIsUnlocking(false)} onDone={(done) => { setIsUnlocking(false); setNotice(done); reload(); }} />}
          {canEdit
            ? <MemberForm key={member.version} id="member" member={member} onReload={reload} onDone={(done) => { setNotice(done); reload(); }} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cambios</Button>} />
            : <Alert tone="info">No puedes cambiar tu propio rol. Pídelo a otro Admin.</Alert>}
          {member.user_id && <Link className="cc-btn cc-btn--secondary" href={`/ajustes/actividad?persona=${encodeURIComponent(member.user_id)}`}>Ver su actividad</Link>}
          {canEdit && member.has_two_steps && <Button variant="tertiary" onClick={() => setIsUnlocking(true)}>Quitar los dos pasos</Button>}
          {canEdit && <Button variant="tertiary" onClick={() => setIsLeaving(true)}>Quitar acceso</Button>}
        </>
      )}
    </Screen>
  );
}
