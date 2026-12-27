'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InviteForm } from '../invite-form';
import type { Notice } from '../team';

const team = '/ajustes/equipo';

/** The form of a phone, with its action at the thumb. A desktop also has it in a panel of the team. */
export function InvitePerson() {
  const [done, setDone] = useState<Notice>();
  return (
    <Screen title="Invitar persona" back={team} needs="team.manage" footer={done ? <Link className="cc-btn cc-btn--primary" href={team}>Volver al equipo</Link> : <Button type="submit" form="invite">Enviar invitación</Button>}>
      {done ? (
        <>
          <Alert tone={done.tone}>{done.text}</Alert>
          <Button variant="secondary" onClick={() => setDone(undefined)}>Invitar a otra persona</Button>
          <Link className="cc-btn cc-btn--primary cc-desktop-action" href={team}>Volver al equipo</Link>
        </>
      ) : <InviteForm id="invite" onDone={setDone} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Enviar invitación</Button>} />}
    </Screen>
  );
}
