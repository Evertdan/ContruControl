'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { roleNames } from '@/components/navigation/modules';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { useSend } from '@/components/use-send';
import { permissions, type Role } from '@/core/shared/permissions';
import { ProjectPicker } from './project-picker';
import type { Notice, TeamMember } from './team';

const order: Role[] = ['resident', 'manager', 'accountant', 'admin'];
type Props = { id: string; member: TeamMember; onDone: (notice: Notice) => void; /** Brings the current data after somebody else changed it. */ onReload: () => void; actions: (busy: boolean) => ReactNode };

/** The role and the projects of somebody who already works in the company. */
export function MemberForm({ id, member, onDone, onReload, actions }: Props) {
  const { busy, problem, send } = useSend();
  const [role, setRole] = useState(member.role);
  const [projects, setProjects] = useState<{ id: string; name?: string }[]>(member.project_ids.map((one) => ({ id: one })));
  const seesAll = permissions['project.read'][role] === 'organization';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const saved = await send('PATCH', `/api/settings/team/members/${member.id}`, { version: member.version, role, project_ids: seesAll ? [] : projects.map((one) => one.id) });
    if (saved) onDone({ tone: 'success', text: `Guardamos los cambios de ${member.name ?? member.email}.` });
  }
  return (
    <form id={id} className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <SelectField label="Rol" value={role} onChange={(event) => setRole(event.target.value as Role)} error={problem?.fields.role}>
        {order.map((each) => <option key={each} value={each}>{roleNames[each]}</option>)}
      </SelectField>
      {seesAll ? <p className="cc-note">Verá todas las obras de la empresa.</p> : <ProjectPicker legend="Obras que ve" chosen={projects} onChange={setProjects} error={problem?.fields.project_ids} />}
      {actions(busy)}
    </form>
  );
}
