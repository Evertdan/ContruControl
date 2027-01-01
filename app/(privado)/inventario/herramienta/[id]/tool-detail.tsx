'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../../finanzas/movement-status';
import { AddPhotos, PhotoList } from '../../photos';
import { useActions } from './actions';
import { pathOf, stateOf, titleOf, type ToolEvent, whereIs, type WholeTool } from '../tool';

/** Where a piece is, who has it, and everything that happened to it. */
export function ToolDetail({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const canEdit = Boolean(permissions['inventory.adjust'][role]);
  const { status, data: tool, reload } = useLoad<WholeTool>(`/api/assets/${id}`);
  const isKept = tool && tool.status !== 'retired';
  const actions = useActions(tool, reload);
  const cover = tool?.photos.find((one) => one.status === 'ready');
  return (
    <Screen title={tool?.name ?? 'Herramienta'} subtitle={tool?.code} back="/inventario/herramienta" needs="inventory.read" action={actions.title || undefined}>
      {status === undefined && !tool && <LoadingList label="Cargando la herramienta" />}
      {status === 404 && <Message title="No encontramos esta herramienta" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !tool && <LoadProblem status={status} title="No pudimos cargar la herramienta" onRetry={reload} />}
      {tool && (
        <>
          <div className="cc-tool">
            {cover
              // eslint-disable-next-line @next/next/no-img-element -- a private file, already compressed
              ? <img className="cc-tool__photo" src={`/api/files/${cover.id}`} alt={`Foto de ${tool.name}`} />
              : <div className="cc-tool__photo"><Icon name="box" size={64} /></div>}
            <div className="cc-stack">
              <section className="cc-card cc-section" aria-label="Datos">
                <h2 className="cc-only-desktop">Datos</h2>
                <dl className="cc-facts">
                  <div><dt>Está en</dt><dd>{whereIs(tool)}</dd></div>
                  <div><dt>Responsable</dt><dd>{tool.responsible ?? 'Sin asignar'}</dd></div>
                  {tool.value_cents !== undefined && <div><dt>Valor</dt><dd>{money(tool.value_cents)}</dd></div>}
                  <div><dt>Desde</dt><dd>{formatDay(tool.since)}</dd></div>
                  {tool.serial_number && <div><dt>Número de serie</dt><dd>{tool.serial_number}</dd></div>}
                </dl>
                <div><Badge {...stateOf(tool)}>{stateOf(tool).label}</Badge></div>
                {/* The account is of the company, not of a project: who only reaches theirs cannot open it. */}
                {tool.rental?.receivable_id && (permissions['income.read'][role] === 'organization'
                  ? <Link className="cc-link" href={`/finanzas/cobro/${tool.rental.receivable_id}`}>{tool.rental.pending_cents ? `Ver su cuenta: faltan ${money(tool.rental.pending_cents)}` : 'Ver su cuenta por cobrar'}</Link>
                  : <p className="cc-note">{tool.rental.pending_cents ? `Faltan ${money(tool.rental.pending_cents)} por cobrar.` : 'No falta nada por cobrar.'}</p>)}
              </section>
              {actions.body}
              {tool.rental && <Alert tone={tool.rental.is_late ? 'error' : 'info'}>{tool.rental.is_late ? 'Debió regresar' : 'Regresa'} el {formatDay(tool.rental.expected_return_on)}.</Alert>}
              {isKept && canEdit && <Link className="cc-link" href={`/inventario/herramienta/${id}/editar`}>Editar datos</Link>}
            </div>
          </div>
          {actions.sheet}
          {(tool.photos.length > 0 || (isKept && canEdit)) && (
            <section className="cc-card cc-section">
              <h2>Fotos</h2>
              <PhotoList photos={tool.photos} label={tool.name} />
              {isKept && canEdit && <AddPhotos key={tool.photos.length} owner={{ asset_id: id }} onDone={reload} />}
            </section>
          )}
          <section className="cc-card cc-section" aria-labelledby="history">
            <h2 id="history">Historial</h2>
            <ul className="cc-divided">{tool.history.map((one) => <li key={one.id}><Happened event={one} /></li>)}</ul>
          </section>
        </>
      )}
    </Screen>
  );
}

function Happened({ event }: { event: ToolEvent }) {
  return (
    <>
      <strong>{titleOf(event)}</strong>
      <p>{[pathOf(event), event.responsible && `con ${event.responsible}`].filter(Boolean).join(', ')}</p>
      {event.notes && <p>{event.notes}</p>}
      <p className="cc-note">{[momentName(event.at, new Date()), event.author].filter(Boolean).join(' · ')}</p>
    </>
  );
}
