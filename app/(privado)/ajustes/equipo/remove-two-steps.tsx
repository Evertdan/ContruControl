'use client';
import type { FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { Notice, TeamMember } from './team';

/** For who lost the phone and the recovery codes. It asks for the password of the Admin. */
export function RemoveTwoSteps({ member, onClose, onDone }: { member: TeamMember; onClose: () => void; onDone: (notice: Notice) => void }) {
  const { busy, problem, send } = useSend();
  const name = member.name ?? member.email;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && (await send('DELETE', `/api/settings/team/members/${member.id}/two-steps`, Object.fromEntries(new FormData(event.currentTarget))))) onDone({ tone: 'success', text: `${name} ya puede entrar solo con su contraseña. Le avisamos por correo.` });
  }
  return (
    <Sheet open title="Quitar los dos pasos" onClose={() => { if (!busy) onClose(); }}>
      <form method="post" className="cc-form" noValidate onSubmit={submit}>
        {problem && !problem.fields.password && <Alert tone="error">{problem.message}</Alert>}
        <p>{name} entrará solo con su contraseña hasta que active otra vez la verificación. Queda en la actividad de la empresa.</p>
        <Alert tone="warning">Hazlo solo si perdió su teléfono y sus códigos. Antes habla con la persona: un mensaje puede ser de alguien más.</Alert>
        <TextField label="Tu contraseña" name="password" type="password" autoComplete="current-password" error={problem?.fields.password} />
        <Button type="submit" variant="danger" busy={busy}>Quitar los dos pasos</Button>
      </form>
    </Sheet>
  );
}
