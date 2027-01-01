'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { listDrafts } from '@/lib/offline/drafts';
import { forget, lostWith, type Pending, retry, sendToItsProject } from '@/lib/offline/pending';
import { type as machine } from '@/lib/offline/equipment';
import { type as expense } from '@/lib/offline/expenses';
import { type as order } from '@/lib/offline/orders';
import type { SyncState } from '@/lib/offline/sync';
import { describe, momentName } from '@/components/offline/describe';
import { KeptQuotes, type KeptQuote } from './kept-quotes';
import { LateNote } from './late-note';
import { useWaiting } from './use-waiting';

/** What the person must do before anything can go up. */
const blocked: Partial<Record<SyncState, string>> = {
  signed_out: 'Tu sesión terminó. Vuelve a entrar con esta misma cuenta para subir tus registros.',
  other_account: 'La sesión abierta es de otra cuenta o empresa. Entra con la tuya para subir estos registros.',
  outdated: 'Hay una versión nueva de la app. Actualiza la página para subir tus registros.',
};
/** The day was closed before this capture arrived. */
const isLate = ({ operation }: Pending) => operation?.type === 'daily_log.upsert' && operation.error?.code === 'DAILY_LOG_CLOSED';
/** Hours without a project, of a machine that has one. */
const isNowhere = ({ operation }: Pending) => operation?.type === machine && operation.state === 'rejected' && operation.payload.project_id === null && Boolean(operation.error?.fields?.project_id);
const records = (total: number) => (total === 1 ? '1 registro' : `${total} registros`);

export function PendingList() {
  const { isOffline, userId, organization: { id: organizationId } } = useMember();
  const [kept, setKept] = useState<KeptQuote[]>([]);
  useEffect(() => { listDrafts<KeptQuote['content']>({ userId, organizationId }).then(setKept, () => {}); }, [userId, organizationId]);
  const { store, state, isUnavailable, syncNow } = useOffline();
  const projects = useRecords<{ id: string; name: string }>('project') ?? [];
  const { waiting, read } = useWaiting();
  const [discarding, setDiscarding] = useState<Pending>();
  const [clarifying, setClarifying] = useState<Pending>();
  const [hasFailed, setHasFailed] = useState(false);
  const [now] = useState(() => new Date());
  const items = waiting?.items ?? [];
  const sent = waiting?.sent ?? [];
  const refused = items.filter(({ problem }) => problem);
  const queued = items.filter(({ problem }) => !problem);
  const isSending = state === 'syncing' && !isOffline;
  const notice = state && blocked[state];

  async function change(action: () => Promise<unknown>, isDiscarded: boolean) {
    setHasFailed(false);
    try {
      await action();
      await read(isDiscarded);
    } catch { setHasFailed(true); }
    setDiscarding(undefined);
  }
  const row = (one: Pending) => describe(one, projects, now);

  return (
    <Screen title="Por subir" subtitle={waiting?.synced_at && `Última sincronización: ${momentName(waiting.synced_at, now)}`} back="/menu">
      {isUnavailable && <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />}
      {!isUnavailable && !waiting && <LoadingList label="Buscando lo que falta por subir" />}
      {hasFailed && <Alert tone="error">No pudimos guardar el cambio en este dispositivo. Intenta de nuevo.</Alert>}
      {notice && <Alert tone="warning">{notice}</Alert>}
      {waiting && items.length === 0 && kept.length === 0 && (
        <StatePanel icon="check" tone="success" title="Todo está al día" detail={sent.length > 0 ? `Subimos ${records(sent.length)}${state === 'synced' && waiting.synced_at ? ` a las ${momentName(waiting.synced_at, now).split(' ').at(-1)}` : ''}.` : 'No tienes registros por subir.'}>
          <Link className="cc-btn cc-btn--primary" href="/inicio">Volver al inicio</Link>
        </StatePanel>
      )}
      {refused.length > 0 && (
        <section className="cc-section" aria-labelledby="refused">
          <h2 id="refused">Necesitan tu revisión</h2>
          <ul className="cc-stack">
            {refused.map((one) => {
              const { title, detail, icon } = row(one);
              return (
                <li key={one.id} className="cc-card">
                  <div className="cc-waiting">
                    <Icon name={icon} size={24} />
                    <div>
                      <strong>{title}</strong>
                      <span className="cc-note">{detail}</span>
                      <Badge tone="error" icon="warning">{one.operation?.state === 'conflict' ? 'Conflicto' : 'Rechazado'}</Badge>
                      <p>{one.problem}</p>
                      <div className="cc-row">
                        {one.operation?.type === expense && one.operation.state === 'rejected' && <Link className="cc-btn cc-btn--secondary" href={`/pendientes/gasto?id=${one.operation.payload.id}`} aria-label={`Corregir: ${title}`}>Corregir gasto</Link>}
                        {one.operation?.type === 'attendance.upsert' && one.operation.state === 'conflict' && <Link className="cc-btn cc-btn--secondary" href={`/personal/lista/comparar?id=${one.id}`} aria-label={`Comparar: ${title}`}>Comparar listas</Link>}
                        {one.operation?.type === 'daily_log.upsert' && one.operation.state === 'conflict' && <Link className="cc-btn cc-btn--secondary" href={`/bitacoras/comparar?id=${one.id}`} aria-label={`Comparar: ${title}`}>Comparar</Link>}
                        {one.operation?.type === order && <Link className="cc-btn cc-btn--secondary" href={`/pedidos/nuevo?id=${one.operation.payload.id}`} aria-label={`Revisar: ${title}`}>Revisar pedido</Link>}
                        {isNowhere(one) && <Button variant="secondary" aria-label={`Registrar en su obra: ${title}`} onClick={() => void change(async () => { await sendToItsProject(store!, one); syncNow(); }, true)}>Registrar en su obra</Button>}
                        {isLate(one) && <Button variant="secondary" aria-label={`Enviar como nota: ${title}`} onClick={() => setClarifying(one)}>Enviar como nota</Button>}
                        {one.operation?.state !== 'conflict' && !isLate(one) && !isNowhere(one) && <Button variant="secondary" aria-label={`Intentar de nuevo: ${title}`} onClick={() => void change(async () => { await retry(store!, one); syncNow(); }, true)}>Intentar de nuevo</Button>}
                        <Button variant="tertiary" aria-label={`Descartar: ${title}`} onClick={() => setDiscarding(one)}>Descartar</Button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {queued.length > 0 && isSending && <Sending sent={sent} queued={queued} titleOf={(one) => row(one).title} />}
      {queued.length > 0 && !isSending && (
        <section className="cc-section" aria-labelledby="queued">
          <h2 id="queued">{isOffline || state === 'offline' ? 'Esperan señal' : 'Esperan su turno'}</h2>
          <ul className="cc-stack">
            {queued.map((one) => {
              const { title, detail, icon } = row(one);
              return <li key={one.id} className="cc-card"><div className="cc-waiting"><Icon name={icon} size={24} /><div><strong>{title}</strong><span className="cc-note">{detail}</span><Badge tone="neutral" icon="cloud">Por subir</Badge></div></div></li>;
            })}
          </ul>
          <p className="cc-note">Abre la app cuando tengas señal para enviar todo.</p>
        </section>
      )}
      {kept.length > 0 && <KeptQuotes quotes={kept} />}
      {items.length > 0 && !notice && <Button variant="secondary" disabled={isSending} onClick={syncNow}><Icon name="sync" />Subir ahora</Button>}
      {clarifying?.operation && <LateNote capture={clarifying.operation} onClose={() => setClarifying(undefined)} onDone={() => { setClarifying(undefined); void read(true); }} />}
      <ConfirmDialog open={Boolean(discarding)} title="Descartar registro" confirm="Descartar" cancel="Volver" onClose={() => setDiscarding(undefined)} onConfirm={() => { if (discarding) void change(() => forget(store!, discarding), true); }}>
        {discarding && <p>{row(discarding).title}. {discarding.operation?.state === 'conflict' ? 'Se queda lo que guardó la otra persona, y lo tuyo no se puede recuperar.' : 'Solo existe en este dispositivo. Si lo descartas, no se puede recuperar.'}</p>}
        {discarding && lostWith(items, discarding) > 0 && <p>También se descarta lo que depende de él: {records(lostWith(items, discarding))}.</p>}
      </ConfirmDialog>
    </Screen>
  );
}

/** Each record as it goes up. */
function Sending({ sent, queued, titleOf }: { sent: Pending[]; queued: Pending[]; titleOf: (one: Pending) => string }) {
  const total = sent.length + queued.length;
  const label = `Subidos ${sent.length} de ${total}`;
  return (
    <>
      <section className="cc-card cc-section" aria-labelledby="sending">
        <h2 id="sending" role="status">{label}</h2>
        <div className="cc-progress cc-progress--collected"><progress aria-labelledby="sending" max={total} value={sent.length} /></div>
      </section>
      <section className="cc-card cc-list" aria-label="Registros">
        <ul>
          {[...sent, ...queued].map((one, place) => {
            const isSent = place < sent.length;
            return (
              <li key={one.id}>
                <span className={`cc-list__icon cc-tone--${isSent ? 'success' : 'neutral'}`}><Icon name={isSent ? 'check' : 'clock'} size={24} /></span>
                <div className="cc-grow"><strong>{titleOf(one)}</strong><span className="cc-note cc-block">{isSent ? 'Subido' : 'En espera'}</span></div>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
