'use client';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { lastAccess } from '@/core/access/domain/last-access';
import { ChangePassword } from './change-password';
import { TwoSteps } from './two-steps';

type Session = { id: string; device: string; entered_at: string; is_this: boolean };

export function Security() {
  return <Screen title="Seguridad" back="/ajustes"><SecurityCards /></Screen>;
}

/** The password, the two steps and the open sessions. */
export function SecurityCards() {
  const { status, data, reload } = useLoad<{ items: Session[] }>('/api/settings/security/sessions');
  const { busy, problem, send, forget } = useSend();
  const [closing, setClosing] = useState<Session>();
  const [isChanging, setIsChanging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [clock] = useState(() => ({ now: new Date(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const done = (text: string) => { setClosing(undefined); setIsChanging(false); setNotice(text); reload(); };
  async function close(session: Session) {
    if (await send('DELETE', `/api/settings/security/sessions/${session.id}`)) done(`Cerramos la sesión de ${session.device}.`);
    else setClosing(undefined);
  }
  return (
    <>
      {notice && <Alert tone="success">{notice}</Alert>}
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <ul className="cc-links" aria-label="Contraseña">
        <li><button type="button" onClick={() => { setNotice(undefined); setIsChanging(true); }}><Icon name="shield" /><span><strong>Cambiar contraseña</strong></span><Icon name="chevron" /></button></li>
      </ul>
      <TwoSteps />
      <section className="cc-card cc-list" aria-labelledby="sessions">
        <h2 id="sessions">Sesiones abiertas</h2>
        {status === undefined && <LoadingList label="Cargando tus sesiones" />}
        {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tus sesiones" onRetry={reload} />}
        <ul>
          {data?.items.map((session) => (
            <li key={session.id}>
              <Icon name={/Android|iPhone|iPad/.test(session.device) ? 'user' : 'grid'} />
              <span><strong>{session.is_this ? 'Este dispositivo' : session.device}</strong><small>{session.is_this && `${session.device} · `}Entró: {lastAccess(session.entered_at, clock)}</small></span>
              {!session.is_this && <Button variant="tertiary" aria-label={`Cerrar la sesión de ${session.device}`} onClick={() => { forget(); setNotice(undefined); setClosing(session); }}>Cerrar</Button>}
            </li>
          ))}
        </ul>
      </section>
      {isChanging && <ChangePassword onClose={() => setIsChanging(false)} onDone={() => done('Cambiamos tu contraseña y cerramos tus otras sesiones.')} />}
      <ConfirmDialog open={Boolean(closing)} title="Cerrar esa sesión" confirm="Cerrar sesión" busy={busy} onConfirm={() => { if (closing) void close(closing); }} onClose={() => { if (!busy) setClosing(undefined); }}>
        <p>{closing?.device} pierde el acceso y se borran sus datos guardados la próxima vez que se conecte. Lo que no haya subido se pierde.</p>
      </ConfirmDialog>
    </>
  );
}
