'use client';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loading, Message } from '@/components/ui/states';
import type { SystemStatus } from '@/core/system/domain/status';

const views = {
  ok: { badge: <Badge tone="success" icon="check">Funcionando</Badge>, text: 'Todo responde con normalidad.' },
  slow: { badge: <Badge tone="warning" icon="clock">Lento</Badge>, text: 'El servicio responde, pero tarda más de lo normal.' },
  down: { badge: <Badge tone="error" icon="warning">Sin servicio</Badge>, text: 'No podemos consultar tus datos. Intenta de nuevo en unos minutos.' },
};
const time = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
type Result = SystemStatus | { state: 'offline' | 'error' };

async function load(): Promise<Result> {
  if (!navigator.onLine) return { state: 'offline' };
  try {
    const body = await (await fetch('/api/system/status', { signal: AbortSignal.timeout(15_000) })).json();
    return body.state in views ? body : { state: 'error' };
  } catch {
    return { state: navigator.onLine ? 'error' : 'offline' };
  }
}

export function StatusCard() {
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(true);
  const show = useCallback((next: Result) => { setResult(next); setBusy(false); }, []);
  const retry = () => { setBusy(true); void load().then(show); };
  useEffect(() => void load().then(show), [show]);

  if (!result) return <div className="cc-card"><Loading label="Revisando el servicio" /></div>;
  const again = <Button variant="secondary" busy={busy} onClick={retry}>Revisar de nuevo</Button>;
  if (result.state === 'offline') return <div className="cc-card"><Message error title="Sin conexión" detail="Conéctate a internet para revisar el servicio." action={again} /></div>;
  if (!('checked_at' in result)) return <div className="cc-card"><Message error title="No pudimos revisar el servicio" detail="Intenta de nuevo en unos minutos." action={again} /></div>;
  const view = views[result.state];
  return (
    <div className="cc-card cc-state" aria-live="polite">
      {view.badge}
      <p>{view.text}</p>
      <p className="cc-note">Revisado: {time.format(new Date(result.checked_at))}</p>
      {again}
    </div>
  );
}
