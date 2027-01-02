'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CodeField } from '@/components/ui/code-field';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { QrCode } from '@/components/ui/qr-code';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';

type Key = { uri: string; key: string; recovery_codes: string[] };
type Step = { name: 'password'; to: 'start' | 'stop' | 'renew' } | ({ name: 'key' } & Key) | { name: 'codes'; codes: string[] };
const address = '/api/settings/security/two-steps';
const asks = {
  start: { title: 'Activar dos pasos', note: 'Necesitas una aplicación de códigos en tu teléfono, como Google Authenticator.', action: 'Continuar' },
  stop: { title: 'Desactivar dos pasos', note: 'Tu cuenta quedará protegida solo con tu contraseña.', action: 'Desactivar' },
  renew: { title: 'Códigos nuevos', note: 'Tus códigos de recuperación anteriores dejan de funcionar.', action: 'Crear códigos' },
};

/** The code that is asked after the password, for who wants it. */
export function TwoSteps() {
  const { organization } = useMember();
  const { status, data, reload } = useLoad<{ is_on: boolean; recovery_codes: number }>(address);
  const { busy, problem, send, forget } = useSend();
  const [step, setStep] = useState<Step>();
  const [notice, setNotice] = useState<string>();
  const go = (next?: Step) => { forget(); setNotice(undefined); setStep(next); };
  const done = (text: string, next?: Step) => { go(next); setNotice(text); reload(); };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !step) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (step.name === 'key') {
      if (await send('PUT', address, body)) done('Activamos la verificación en dos pasos.', { name: 'codes', codes: step.recovery_codes });
    } else if (step.name === 'password' && step.to === 'start') {
      const key = await send<Key>('POST', address, body);
      if (key) go({ name: 'key', ...key });
    } else if (step.name === 'password' && step.to === 'renew') {
      const made = await send<{ recovery_codes: string[] }>('POST', `${address}/recovery-codes`, body);
      if (made) done('Creamos tus códigos nuevos.', { name: 'codes', codes: made.recovery_codes });
    } else if (await send('DELETE', address, body)) done('Desactivamos la verificación en dos pasos.');
  }
  const fields = problem?.fields ?? {};
  const trouble = problem && Object.keys(fields).length === 0 && <Alert tone="error">{problem.message}</Alert>;
  const close = () => { if (!busy) setStep(undefined); };
  if (!data) return status === undefined ? <LoadingList label="Cargando la verificación en dos pasos" /> : <LoadProblem status={status} title="No pudimos cargar la verificación en dos pasos" onRetry={reload} />;
  return (
    <>
      {notice && !step && <Alert tone="success">{notice}</Alert>}
      {!data.is_on && organization.role === 'admin' && <Alert tone="info">Activa la verificación en dos pasos. Como Admin, tu cuenta abre todos los datos de la empresa.</Alert>}
      <div className="cc-card cc-choices cc-switches">
        <label className="cc-check"><input type="checkbox" checked={data.is_on} onChange={() => go({ name: 'password', to: data.is_on ? 'stop' : 'start' })} /><span>Verificación en dos pasos<span className="cc-note cc-block">Pide un código al entrar</span></span></label>
        {data.is_on && <div className="cc-two-steps"><p className="cc-note">{data.recovery_codes === 1 ? 'Te queda 1 código de recuperación.' : `Te quedan ${data.recovery_codes} códigos de recuperación.`}</p><Button variant="tertiary" onClick={() => go({ name: 'password', to: 'renew' })}>Crear códigos nuevos</Button></div>}
      </div>
      {step?.name === 'password' && (
        <Sheet open title={asks[step.to].title} onClose={close}>
          <form method="post" className="cc-form" noValidate onSubmit={submit}>
            {trouble}
            <p>{asks[step.to].note}</p>
            <TextField label="Tu contraseña" name="password" type="password" autoComplete="current-password" error={fields.password} />
            <Button type="submit" variant={step.to === 'stop' ? 'danger' : 'primary'} busy={busy}>{asks[step.to].action}</Button>
          </form>
        </Sheet>
      )}
      {step?.name === 'key' && (
        <Sheet open title="Agrega tu cuenta" onClose={close}>
          <form method="post" className="cc-form" noValidate onSubmit={submit}>
            {trouble}
            <div className="cc-only-desktop"><p>Escanea este código con tu aplicación de códigos:</p><QrCode text={step.uri} label="Código QR para tu aplicación de códigos" /></div>
            <p className="cc-only-phone">Agrega una cuenta con esta clave:</p>
            <p className="cc-only-desktop">O agrega una cuenta con esta clave:</p>
            <p className="cc-secret">{step.key.match(/.{1,4}/g)!.join(' ')}</p>
            <CopyButton text={step.key}>Copiar clave</CopyButton>
            <a className="cc-btn cc-btn--secondary" href={step.uri}>Abrir en mi aplicación</a>
            <p>Escribe el código que te muestra:</p>
            <CodeField error={fields.code} />
            <Button type="submit" busy={busy}>Activar</Button>
          </form>
        </Sheet>
      )}
      {step?.name === 'codes' && (
        <Sheet open title="Códigos de recuperación" onClose={() => setStep(undefined)}>
          <div className="cc-form">
            {notice && <Alert tone="success">{notice}</Alert>}
            <p>Guárdalos fuera de tu teléfono: cada uno te deja entrar una vez si lo pierdes. No los volveremos a mostrar.</p>
            <ul className="cc-secret" aria-label="Códigos de recuperación">{step.codes.map((code) => <li key={code}>{code}</li>)}</ul>
            <CopyButton text={step.codes.join('\n')}>Copiar códigos</CopyButton>
            <a className="cc-btn cc-btn--secondary" download="contrucontrol-codigos.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Códigos de recuperación de ContruControl\n\n${step.codes.join('\n')}\n`)}`}>Descargar</a>
            <Button onClick={() => setStep(undefined)}>Ya los guardé</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}

function CopyButton({ text, children }: { text: string; children: string }) {
  const [isCopied, setIsCopied] = useState<boolean>();
  const copy = async () => setIsCopied((await navigator.clipboard?.writeText(text).then(() => true, () => false)) ?? false);
  return (
    <>
      <Button variant="secondary" onClick={() => void copy()}>{children}</Button>
      <p role="status" className="cc-note">{isCopied === undefined ? '' : isCopied ? 'Copiado.' : 'No pudimos copiar. Selecciona el texto y cópialo.'}</p>
    </>
  );
}
