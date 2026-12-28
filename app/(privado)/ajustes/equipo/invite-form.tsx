'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { roleNames } from '@/components/navigation/modules';
import { Alert } from '@/components/ui/alert';
import { TextField } from '@/components/ui/field';
import { useSend } from '@/components/use-send';
import { formatMxn } from '@/core/shared/money';
import { permissions, type Role } from '@/core/shared/permissions';
import { ProjectPicker } from './project-picker';
import type { Notice } from './team';

const order: Role[] = ['resident', 'manager', 'accountant', 'admin'];

/** Asks who, with which role and for which projects. `actions` receives whether it is being sent. */
export function InviteForm({ id, onDone, actions }: { id: string; onDone: (notice: Notice) => void; actions?: (busy: boolean) => ReactNode }) {
  const { organization } = useMember();
  const { busy, problem, send } = useSend();
  const [role, setRole] = useState<Role>('resident');
  const [projects, setProjects] = useState<{ id: string; name?: string }[]>([]);
  const limit = formatMxn(BigInt(organization.limits.manager_approve_limit_cents)).replace(/\.00$/, '');
  const notes: Record<Role, string> = {
    resident: 'Pasa lista, bitácora, gastos y entregas', manager: `Dirige sus obras y autoriza hasta ${limit}`, accountant: 'Ve y registra finanzas y prenómina', admin: 'Puede hacer todo',
  };
  const seesAll = permissions['project.read'][role] === 'organization';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    const answer = await send<{ email_sent: boolean }>('POST', '/api/settings/team', { email, role, project_ids: seesAll ? [] : projects.map((one) => one.id) });
    if (answer) onDone(answer.email_sent ? { tone: 'success', text: `Enviamos la invitación a ${email}.` } : { tone: 'warning', text: `Guardamos la invitación de ${email}, pero el correo no salió. Reenvíala en unos minutos.` });
  }
  return (
    <form id={id} className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <TextField label="Correo" name="email" type="email" autoComplete="off" inputMode="email" error={problem?.fields.email} />
      <fieldset className="cc-choices">
        <legend>Rol</legend>
        {order.map((each) => (
          <label key={each} className="cc-choice">
            <input type="radio" name="role" value={each} checked={role === each} onChange={() => setRole(each)} />
            <span><strong>{roleNames[each]}</strong><span className="cc-note cc-block">{notes[each]}</span></span>
          </label>
        ))}
      </fieldset>
      {seesAll ? <p className="cc-note">Verá todas las obras de la empresa.</p> : <ProjectPicker chosen={projects} onChange={setProjects} error={problem?.fields.project_ids} />}
      {role === 'resident' && <Alert tone="info">Un residente no ve contratos, costos, utilidad ni sueldos.</Alert>}
      {actions?.(busy)}
    </form>
  );
}
