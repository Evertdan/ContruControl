'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { Notice, TeamMember } from './team';

type Props = { member: TeamMember; team: TeamMember[]; onClose: () => void; onDone: (notice: Notice) => void };

/** Takes the access away and says who receives the projects. */
export function RemoveAccess({ member, team, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [heir, setHeir] = useState('');
  const others = team.filter((one) => one.status === 'active' && one.id !== member.id);
  const count = member.project_ids.length;
  const name = member.name ?? member.email;
  async function remove() {
    if (await send('POST', `/api/settings/team/members/${member.id}/revoke`, { transfer_to: heir || null })) onDone({ tone: 'success', text: `${name} ya no tiene acceso.` });
  }
  return (
    <Sheet open title="Quitar acceso" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p>{name} saldrá de esta empresa en todos sus dispositivos. Lo que registró se conserva.</p>
      {(count > 0 || problem?.fields.transfer_to) && (
        <SelectField label="Pasar sus obras a" hint={count === 0 ? 'Acaba de recibir obras.' : count === 1 ? 'Tiene 1 obra.' : `Tiene ${count} obras.`} value={heir} onChange={(event) => setHeir(event.target.value)} error={problem?.fields.transfer_to}>
          <option value="">Elige a una persona</option>
          {others.map((one) => <option key={one.id} value={one.id}>{one.name ?? one.email}</option>)}
        </SelectField>
      )}
      <Alert tone="warning">Pídele antes que suba los registros pendientes de su teléfono. Los que no suba se perderán.</Alert>
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Conservar acceso</Button>
        <Button variant="danger" busy={busy} onClick={remove}>Quitar acceso</Button>
      </div>
    </Sheet>
  );
}
