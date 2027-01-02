'use client';
import { useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { canRing, isRinging, startRinging, stopRinging } from '@/components/navigation/this-device';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { noticeAudience } from '@/core/shared/notice-audience';
import { permissions } from '@/core/shared/permissions';
import { SettingsTabs } from '../tabs';

type Preferences = { types: string[]; push: boolean; email: boolean; /** Without it the server cannot call any phone. */ push_key: string | null };
const kinds = [
  ['receivables', 'Cobros por vencer', ''], ['approvals', 'Autorizaciones', 'Gastos y pedidos'], ['projects', 'Obras fuera de presupuesto', 'También el avance desfasado'],
  ['stock', 'Material por acabarse', ''], ['attendance', 'Lista sin pasar', 'Días laborables, a las 10:00'], ['equipment', 'Fallas de equipo', 'También el mantenimiento pendiente'],
] as const;

/** Each touch is saved: there is nothing else to press. */
export function NoticeSettings() {
  const { status, data, reload } = useLoad<Preferences>('/api/settings/notifications');
  return (
    <Screen title="Notificaciones" back="/ajustes">
      <SettingsTabs />
      {status === undefined && !data && <LoadingList label="Cargando tus avisos" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tus avisos" onRetry={reload} />}
      {data && <Choices saved={data} />}
    </Screen>
  );
}

function Choices({ saved }: { saved: Preferences }) {
  const { busy, problem, send } = useSend();
  const { role } = useMember().organization;
  // A client answers a quote, and only who created it is told.
  const hearsClients = Boolean(permissions['quote.create'][role]);
  // The stored choice keeps every type: the same person may have another role in another company.
  const [types, setTypes] = useState(saved.types);
  const toggle = async (type: string) => {
    const before = types;
    const next = types.includes(type) ? types.filter((one) => one !== type) : [...types, type];
    setTypes(next);
    if (!(await send('PATCH', '/api/settings/notifications', { types: next }))) setTypes(before);
  };
  return (
    <>
      <ThisDevice saved={saved} />
      <section className="cc-card cc-section" aria-labelledby="kinds">
        <h2 id="kinds">Qué</h2>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <fieldset className="cc-form cc-fieldset" aria-labelledby="kinds" disabled={busy}>
          {kinds.filter(([type]) => noticeAudience[type].includes(role)).map(([type, label, detail]) => (
            <label key={type} className="cc-check"><input type="checkbox" checked={types.includes(type)} onChange={() => void toggle(type)} /><span>{label}{detail && <span className="cc-note cc-block">{type === 'approvals' && hearsClients ? 'Gastos, pedidos y respuestas de tus clientes' : detail}</span>}</span></label>
          ))}
        </fieldset>
        <p className="cc-note">Lo que apagues ya no te avisa. Los avisos de algo pendiente salen de tu bandeja en unos minutos; los de algo que ya pasó se quedan.</p>
      </section>
    </>
  );
}

function ThisDevice({ saved: { push, push_key, email } }: { saved: Preferences }) {
  const { busy, problem, send } = useSend();
  const isAdmin = Boolean(permissions['organization.close'][useMember().organization.role]);
  const [state, setState] = useState<'loading' | 'missing' | 'off' | 'on' | 'busy'>('loading');
  const [isWritten, setIsWritten] = useState(email);
  const [trouble, setTrouble] = useState<string>();
  useEffect(() => {
    let isCurrent = true;
    const read = async () => (!push_key || !canRing() ? 'missing' as const : push && (await isRinging()) ? 'on' as const : 'off' as const);
    read().catch(() => 'missing' as const).then((one) => { if (isCurrent) setState(one); });
    return () => { isCurrent = false; };
  }, [push, push_key]);
  async function start() {
    setState('busy');
    setTrouble(undefined);
    try {
      const device = await startRinging(push_key!);
      if (device === 'denied') setTrouble('Este navegador tiene bloqueados los avisos de ContruControl. Permítelos en sus ajustes e intenta de nuevo.');
      // The preference is of the person: who had turned off every phone turns them on again here.
      else if ((await send('POST', '/api/push-subscriptions', device)) && (await send('PATCH', '/api/settings/notifications', { push: true }))) return setState('on');
      else await stopRinging();
    } catch {
      setTrouble('No pudimos activar los avisos en este dispositivo. Intenta de nuevo.');
    }
    setState('off');
  }
  async function write() {
    setIsWritten(!isWritten);
    if (!(await send('PATCH', '/api/settings/notifications', { email: !isWritten }))) setIsWritten(isWritten);
  }
  async function stop() {
    setState('busy');
    setTrouble(undefined);
    await stopRinging().then(() => setState('off'), () => { setTrouble('No pudimos quitar los avisos de este dispositivo. Intenta de nuevo.'); setState('on'); });
  }
  return (
    <section className="cc-card cc-section" aria-labelledby="where">
      <h2 id="where">Dónde</h2>
      {(trouble ?? problem) && <Alert tone="error">{trouble ?? problem?.message}</Alert>}
      <p>{state === 'on' ? 'Este dispositivo te avisa, aunque la app esté cerrada.' : 'Tus avisos siempre están en la campana.'}</p>
      {state === 'missing' && <Alert tone="info">{push_key ? 'Este navegador no puede avisarte. En un iPhone, primero instala ContruControl en tu pantalla de inicio.' : 'Los avisos en el teléfono todavía no están disponibles.'}</Alert>}
      {(state === 'off' || state === 'busy') && <Button busy={state === 'busy'} onClick={() => void start()}>Avisarme en este dispositivo</Button>}
      {state === 'on' && <Button variant="secondary" onClick={() => void stop()}>Dejar de avisar aquí</Button>}
      <label className="cc-check"><input type="checkbox" checked={isWritten} disabled={busy} onChange={() => void write()} />Por correo</label>
      {isAdmin && <p className="cc-note">El aviso antes de cada cobro de tu plan y los del cierre de la cuenta llegan siempre por correo: no se pueden apagar.</p>}
    </section>
  );
}
