'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { Notice, TeamMember } from './team';

/** Sends an invitation again or cancels it. */
export function Invitation({ member, onClose, onDone }: { member: TeamMember | undefined; onClose: () => void; onDone: (notice: Notice) => void }) {
  const { busy, problem, send } = useSend();
  const [asked, setAsked] = useState<'resend' | 'cancel'>();
  if (!member) return null;
  const { id, email } = member;
  const url = `/api/settings/team/invitations/${id}`;
  async function resend() {
    setAsked('resend');
    const answer = await send<{ email_sent: boolean }>('POST', url);
    if (answer) onDone(answer.email_sent ? { tone: 'success', text: `Enviamos otro correo a ${email}.` } : { tone: 'warning', text: `La invitación de ${email} sigue pendiente, pero el correo no salió. Reenvíala en unos minutos.` });
  }
  async function cancel() {
    setAsked('cancel');
    if (await send('DELETE', url)) onDone({ tone: 'success', text: `Cancelaste la invitación de ${email}.` });
  }
  return (
    <Sheet open title="Reenviar invitación" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p>Enviaremos otro correo a {email}. La invitación anterior deja de funcionar.</p>
      <div className="cc-row">
        <Button variant="secondary" busy={busy && asked === 'cancel'} disabled={busy && asked !== 'cancel'} onClick={cancel}>Cancelar invitación</Button>
        <Button busy={busy && asked === 'resend'} disabled={busy && asked !== 'resend'} onClick={resend}>Reenviar</Button>
      </div>
    </Sheet>
  );
}
