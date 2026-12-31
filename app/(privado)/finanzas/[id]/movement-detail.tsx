'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message, StatePanel } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { expenseCategories, incomeCategories, paymentMethods } from '@/core/finance/domain/expense';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { money, type Movement, MovementBadge } from '../movement-status';
import { canAskCorrection, canDecide, correctionOf, Impact, RequestCorrection, useDecision } from './decide';
import { CancelMovement } from './cancel-movement';
import { MovementOptions } from './movement-options';

export type Receipt = { id: string; name: string; type: string; status: string };
export type Detail = Movement & { files: Receipt[]; names: Record<'project' | 'supplier' | 'author' | 'decider', string | null>; budget_line?: { name: string; budget_cents: number; spent_cents: number } | null; /** What a pending one will cost its project. */ cost_cents?: number };

const categories: Record<string, string> = { ...incomeCategories, ...expenseCategories };
const methods: Record<string, string> = paymentMethods;
// The rest are corrected from the collection, the payment or the payroll that they come from.
const isOwn = ({ source_type }: Movement) => source_type === 'direct' || source_type === 'equipment_event';

export function MovementDetail({ id }: { id: string }) {
  const { userId, organization: { role, limits } } = useMember();
  const { status, data, reload } = useLoad<Detail>(`/api/transactions/${id}`);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [isApproved, setIsApproved] = useState(false);
  const [hasOptions, setHasOptions] = useState(false);
  const refresh = () => { setIsAsking(false); reload(); };
  const done = (text: string, isApproval = false) => { setNotice(text); setIsApproved(isApproval); refresh(); };
  const { buttons, panel } = useDecision(data, { onDone: done, onReload: refresh });
  const decides = data && canDecide(data, { userId, role });
  const isMissing = status === 404 || status === 422;
  const isWaiting = data?.status === 'pending';
  const asker = isWaiting && data.type === 'expense' && data.names.author && `Lo pide ${data.names.author}`;
  const mayAsk = Boolean(data && isOwn(data) && canAskCorrection(data, role, limits.manager_approve_limit_cents));
  const mayCancel = Boolean(data?.status === 'approved' && isOwn(data) && permissions[`${data.type}.update`][role]);
  const askCorrection = () => { setNotice(undefined); setIsApproved(false); setIsAsking(true); };
  const receipt = data?.files.find((file) => file.status === 'ready');
  const ask = mayAsk && <Button variant="secondary" onClick={askCorrection}>Pedir corrección</Button>;
  const cancel = data && mayCancel && <Button variant="secondary" onClick={() => setIsCancelling(true)}><Icon name="close" />Cancelar {data.type === 'expense' ? 'gasto' : 'ingreso'}</Button>;
  return (
    <Screen title={data?.description ?? 'Movimiento'} subtitle={data && [asker, data.names.project, formatDay(data.occurred_on)].filter(Boolean).join(' · ')} back="/finanzas" needs="expense.read" footer={decides && <div className="cc-row cc-row--fill">{buttons}</div>} action={(ask || cancel) && <>{ask}{cancel}</>}>
      {status === undefined && !data && <LoadingList label="Cargando el movimiento" />}
      {isMissing && <Message title="No encontramos este movimiento" detail="Puede que ya no tengas acceso a su obra." />}
      {status !== undefined && !isMissing && !data && <LoadProblem status={status} title="No pudimos cargar el movimiento" onRetry={reload} />}
      {data && (
        <>
          {isApproved ? (
            <StatePanel icon="check" tone="success" title="Gasto autorizado" detail={data.names.project ? `Se cargó a ${data.names.project}.` : 'Ya cuenta en los gastos.'}>
              <Link className="cc-btn cc-btn--primary" href="/finanzas">Volver a Finanzas</Link>
              {data.project_id && <Link className="cc-btn cc-btn--secondary" href={`/proyectos/${data.project_id}`}>Ver la obra</Link>}
            </StatePanel>
          ) : notice && <Alert tone="success">{notice}</Alert>}
          {data.status === 'pending' && data.required_approver && <Alert tone="warning">{data.required_approver === 'admin' ? 'Solo un administrador puede autorizarlo.' : 'Lo autoriza el gerente de la obra o un administrador.'}</Alert>}
          {panel}
          {decides && <div className="cc-only-desktop"><div className="cc-row">{buttons}</div></div>}
          {data.decision_reason && <Alert tone={data.status === 'rejected' ? 'error' : 'info'}>Motivo: {data.decision_reason}</Alert>}
          {correctionOf(data, { userId, role }) && <Link className={`cc-btn cc-btn--${data.status === 'rejected' ? 'primary' : 'secondary'}`} href={`/finanzas/${id}/corregir`}>{data.status === 'rejected' ? 'Corregir y reenviar' : 'Editar gasto'}</Link>}
          {!isWaiting && (
            <div className="cc-only-phone">
              <section className="cc-card cc-hero cc-section" aria-label="Importe">
                <div className="cc-split">
                  <strong className="cc-flow__total">{money(data.total_cents)}</strong>
                  {(receipt || mayAsk || mayCancel) && <Button variant="icon" aria-label="Más opciones" aria-haspopup="dialog" onClick={() => setHasOptions(true)}><Icon name="menu" size={24} /></Button>}
                </div>
                {data.tax_cents > 0 && <p className="cc-note">Subtotal <span>{money(data.subtotal_cents)}</span> · IVA <span>{money(data.tax_cents)}</span></p>}
                <p><MovementBadge {...data} /></p>
              </section>
            </div>
          )}
          {hasOptions && (
            <MovementOptions movement={data} receipt={receipt} onClose={() => setHasOptions(false)}
              onAsk={mayAsk ? () => { setHasOptions(false); askCorrection(); } : undefined} onCancel={mayCancel ? () => { setHasOptions(false); setIsCancelling(true); } : undefined} />
          )}
          {/* A phone reads what waits for approval before its receipt. */}
          <div className="cc-company">
            {isWaiting ? <div className="cc-stack"><Amounts movement={data} /><Impact movement={data} /></div>
              : <div className="cc-stack"><div className="cc-only-desktop"><Amounts movement={data} /></div><Facts movement={data} /></div>}
            <div className="cc-company__main"><Receipts id={id} files={data.files} /></div>
            {isWaiting && <Facts movement={data} />}
          </div>
          {data.status === 'approved' && !isOwn(data) && <p className="cc-note">Este movimiento viene de otro registro. Para corregirlo, cancela ese cobro o pago.</p>}
          {isAsking && <RequestCorrection movement={data} onClose={() => setIsAsking(false)} onDone={done} onReload={refresh} />}
          {cancel && (
            <div className="cc-only-phone">
              <p className="cc-note">Un movimiento aprobado no se borra. Si está mal, cancélalo con un motivo y queda el registro.</p>
              {cancel}
            </div>
          )}
          {isCancelling && <CancelMovement movement={data} project={data.names.project} onClose={() => setIsCancelling(false)} onDone={() => { setIsCancelling(false); reload(); }} onReload={() => { setIsCancelling(false); reload(); }} />}
        </>
      )}
    </Screen>
  );
}

export function Amounts({ movement }: { movement: Detail }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="amount">
      <h2 id="amount">Importe</h2>
      <dl className="cc-facts">
        {movement.tax_cents > 0 && <><div><dt>Subtotal</dt><dd>{money(movement.subtotal_cents)}</dd></div><div><dt>IVA</dt><dd>{money(movement.tax_cents)}</dd></div></>}
        <div className="cc-facts__total"><dt>Total</dt><dd>{money(movement.total_cents)}</dd></div>
      </dl>
      {(movement.cost_cents ?? 0) > movement.subtotal_cents && <p className="cc-note">A la obra se le carga el total, porque su IVA no se recupera.</p>}
      <p><MovementBadge {...movement} /></p>
    </section>
  );
}

function Facts({ movement }: { movement: Detail }) {
  const { names, files } = movement;
  const facts = [
    ['Folio', movement.folio], ['Categoría', categories[movement.category] ?? 'Otros'], ['Obra', names.project], ['Partida', movement.budget_line?.name], ['Proveedor', names.supplier],
    ['Pago', methods[movement.payment_method]], ['Factura', movement.has_invoice ? (files.some(({ type }) => type === 'application/xml') ? 'Sí, XML adjunto' : 'Sí') : 'No'],
    ['Registró', names.author], [movement.status === 'cancelled' ? 'Canceló' : movement.status === 'rejected' ? 'Rechazó' : 'Autorizó', names.decider],
  ].filter(([, value]) => value);
  return (
    <section className="cc-card cc-section" aria-labelledby="facts">
      <h2 id="facts">Datos</h2>
      <dl className="cc-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}

function Receipts({ id, files }: { id: string; files: Receipt[] }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="receipts">
      <h2 id="receipts">Comprobante</h2>
      {files.length === 0 && <p className="cc-note">No tiene comprobante.</p>}
      {files.length > 0 && (
        <ul className="cc-files">
          {files.map((file) => (
            <li key={file.id}>
              {file.status !== 'ready' ? <><Icon name="cloud" /><span>{file.name}<span className="cc-note cc-block">Todavía no termina de subir desde el teléfono de quien lo tomó.</span></span></>
                // eslint-disable-next-line @next/next/no-img-element -- a private file, whose address ends
                : file.type.startsWith('image/') ? <Link href={`/finanzas/${id}/comprobante/${file.id}`}><img className="cc-photo" src={`/api/files/${file.id}`} alt={`Abrir ${file.name}`} /></Link>
                : <><Icon name="file" /><Link href={`/finanzas/${id}/comprobante/${file.id}`}>{file.name}</Link></>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
