'use client';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { missingFromCopy } from '@/core/account/domain/copy-content';

type Copy = { id: string; requested_at: string; status: 'pending' | 'ready' | 'failed' | 'expired'; parts: { name: string; url: string }[] };
type Found = { copy: Copy | null; left_today: number };
const address = '/api/account/export';
const states: Record<Copy['status'], { tone: Tone; icon: IconName; label: string; detail: string }> = {
  pending: { tone: 'info', icon: 'clock', label: 'En preparación', detail: 'Puede tardar varios minutos. Puedes salir de esta pantalla: la copia se sigue preparando.' },
  ready: { tone: 'success', icon: 'check', label: 'Lista', detail: 'Descarga todos los archivos y guárdalos en un lugar seguro.' },
  failed: { tone: 'error', icon: 'warning', label: 'No se pudo preparar', detail: 'Inténtalo de nuevo. Este intento no cuenta para el límite del día.' },
  expired: { tone: 'neutral', icon: 'clock', label: 'Ya no está disponible', detail: 'Pide una copia nueva para descargar tus datos.' },
};
const moment = (date: string) => new Date(date).toLocaleString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

const missing = new Intl.ListFormat('es').format(missingFromCopy);

/** Asks for a copy of everything, says how it goes and downloads its files. */
export function DataCopy() {
  const { status, data, reload } = useLoad<Found>(address);
  const { busy, problem, send } = useSend();
  // Sending it again after a cut is the same request, not another one of the day.
  const [next, setNext] = useState(() => crypto.randomUUID());
  const copy = data?.copy;
  const isPending = copy?.status === 'pending';
  useEffect(() => {
    if (!isPending) return;
    const timer = setTimeout(reload, 5_000);
    return () => clearTimeout(timer);
  }, [isPending, data, reload]);
  async function ask() {
    if (!(await send('POST', address, { id: next }))) return;
    setNext(crypto.randomUUID());
    reload();
  }
  /** The address of a file only works for some minutes, so it is asked for when it is needed. */
  async function download(index: number) {
    const fresh = await send<Found>('GET', address);
    const part = fresh?.copy?.id === copy?.id ? fresh?.copy?.parts[index] : undefined;
    if (part) window.location.assign(part.url);
    else if (fresh) reload();
  }
  if (!data) return status === undefined ? <LoadingList label="Cargando tus copias" /> : <LoadProblem status={status} title="No pudimos cargar tus copias" onRetry={reload} />;
  const state = copy && states[copy.status];
  return (
    <section className="cc-card cc-section" aria-labelledby="copy">
      <h2 id="copy">Copia de tus datos</h2>
      <p>Incluye todas las listas de la empresa en archivos CSV, que se abren con Excel, y las fotos y documentos que subiste.</p>
      {missing && <p>No incluye los PDF que hace la app: {missing}. Descárgalos desde cada pantalla.</p>}
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {!copy && <p className="cc-note">Todavía no has pedido ninguna copia.</p>}
      {copy && state && (
        <div className="cc-section" aria-live="polite">
          <div className="cc-split">
            <h3>Copia del {moment(copy.requested_at)}</h3>
            <Badge tone={state.tone} icon={state.icon}>{state.label}</Badge>
          </div>
          <p className="cc-note">{state.detail}</p>
        </div>
      )}
      {copy?.status === 'ready' && (
        <ul className="cc-links" aria-label="Archivos de la copia">
          {copy.parts.map(({ name }, index) => (
            <li key={name}>
              <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) void download(index); }}>
                <Icon name={index === 0 ? 'file' : 'camera'} />
                <span><strong>{name}</strong><small>{index === 0 ? 'Tus listas' : 'Fotos y documentos'}</small></span>
                <Icon name="download" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!isPending && data.left_today > 0 && <Button variant={copy?.status === 'ready' ? 'secondary' : 'primary'} busy={busy} onClick={() => void ask()}>{!copy ? 'Pedir una copia' : copy.status === 'failed' ? 'Intentar de nuevo' : 'Pedir otra copia'}</Button>}
      <p className="cc-note">
        {data.left_today === 0 ? 'Ya pediste 3 copias en un día. Mañana puedes pedir otra.' : 'Puedes pedir hasta 3 copias al día.'} Las fotos y documentos se reparten en archivos ZIP de unos 50 MB.
      </p>
    </section>
  );
}
