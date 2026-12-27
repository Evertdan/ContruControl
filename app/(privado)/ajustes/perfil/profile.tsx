'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { SecurityCards } from '../seguridad/security';
import { SettingsTabs } from '../tabs';
import { Photo } from './photo';
import { Signature } from './signature';

type OwnProfile = { name: string; phone: string | null; email: string | null; has_photo: boolean; has_signature: boolean };

export function Profile() {
  const { reload: reloadMember } = useMember();
  const { status, data, reload } = useLoad<OwnProfile>('/api/settings/profile');
  const { busy, problem, send } = useSend();
  const [isSaved, setIsSaved] = useState(false);
  const fields = problem?.fields ?? {};
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setIsSaved(false);
    const { name, phone } = Object.fromEntries(new FormData(event.currentTarget));
    if (!(await send('PATCH', '/api/settings/profile', { name, phone }))) return;
    setIsSaved(true);
    reloadMember(); // its name is in the frame of every screen
  }
  return (
    <Screen title="Mi perfil" back="/ajustes" footer={data && <Button type="submit" form="profile" busy={busy}>Guardar cambios</Button>}>
      <SettingsTabs />
      {isSaved && <Alert tone="success">Guardamos tus datos.</Alert>}
      {problem && Object.keys(fields).length === 0 && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && <LoadingList label="Cargando tu perfil" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tu perfil" onRetry={reload} />}
      {data && (
        <div className="cc-company">
          <Photo hasPhoto={data.has_photo} />
          <div className="cc-company__main">
            <form id="profile" method="post" className="cc-card cc-form" noValidate onSubmit={save} onChange={() => setIsSaved(false)}>
              <h2 className="cc-only-desktop">Tus datos</h2>
              <div className="cc-pair">
                <TextField label="Nombre" name="name" autoComplete="name" maxLength={120} defaultValue={data.name} error={fields.name} />
                <TextField label="Teléfono" name="phone" type="tel" autoComplete="tel" defaultValue={data.phone ?? ''} error={fields.phone} />
              </div>
              <TextField label="Correo" type="email" readOnly value={data.email ?? ''} hint="Es con el que entras. Por ahora no se puede cambiar." />
              <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cambios</Button>
            </form>
            {/* A phone has it in its own screen. */}
            <div className="cc-only-desktop"><SecurityCards /></div>
          </div>
          <Signature hasSignature={data.has_signature} />
        </div>
      )}
    </Screen>
  );
}
