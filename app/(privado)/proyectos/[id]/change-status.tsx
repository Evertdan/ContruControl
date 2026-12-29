'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { ProjectStatus } from '../project-status';

type Target = Record<'action' | 'done' | 'effect', string> & { isRed?: boolean };
/** Where it can go from each state. Only an Admin reopens a finished one. */
export const targetsOf = (status: ProjectStatus, isAdmin: boolean): ProjectStatus[] =>
  ({ active: ['suspended', 'completed', 'cancelled'], suspended: ['active', 'cancelled'], completed: isAdmin ? ['active'] : [], cancelled: [] } satisfies Record<ProjectStatus, ProjectStatus[]>)[status];
const stopped = 'no se pasa lista ni se crean pedidos o estimaciones. Sí puedes registrar cobros, pagos y gastos con fecha anterior.';
const targets: Record<ProjectStatus, Target> = {
  active: { action: 'Reactivar', done: 'La obra está activa otra vez.', effect: 'Vuelve a admitir listas, pedidos y estimaciones.' },
  suspended: { action: 'Suspender', done: 'Suspendimos la obra.', effect: `Mientras esté suspendida ${stopped}` },
  completed: { action: 'Terminar', done: 'Terminamos la obra.', effect: `Desde ahora ${stopped} Solo un administrador puede reabrirla.`, isRed: true },
  cancelled: { action: 'Cancelar', done: 'Cancelamos la obra.', effect: 'Es definitivo: no se puede reactivar. Sus cobros y gastos se conservan para tus reportes.', isRed: true },
};

/** The usual reasons of a suspension. Any other one is written. */
const reasons = ['Falta de pago', 'Clima', 'Permisos', 'Otro'];

type Props = { project: { id: string; name: string; status: ProjectStatus }; isAdmin: boolean; onClose: () => void; onDone: (notice: string) => void };

export function ChangeStatus({ project: { id, name, status }, isAdmin, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const options = targetsOf(status, isAdmin);
  const [next, setNext] = useState(options[0]!);
  const [reason, setReason] = useState('');
  const [preset, setPreset] = useState('');
  const seesCosts = Boolean(permissions['project.read_costs'][useMember().organization.role]);
  const isPreset = next === 'suspended' && preset !== 'Otro';
  const { action, done, effect, isRed } = targets[next];
  async function change() {
    if (await send('POST', `/api/projects/${id}/status`, { status: next, reason: isPreset ? preset : reason })) onDone(done);
  }
  /** What follows the choice. Finishing with something open says so in its button. */
  const rest = (hasPending: boolean) => (
    <>
        {next === 'cancelled' && seesCosts && <Collected id={id} />}
        {next === 'suspended' && (
          <SelectField label="Motivo" value={preset} error={isPreset ? problem?.fields.reason : undefined} onChange={(event) => setPreset(event.target.value)}>
            <option value="">Elige uno</option>
            {reasons.map((one) => <option key={one}>{one}</option>)}
          </SelectField>
        )}
        {!isPreset && <TextAreaField label={next === 'suspended' ? 'Otro motivo' : 'Motivo'} rows={2} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />}
        <p className="cc-note">{effect}</p>
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
          <Button variant={isRed ? 'danger' : 'primary'} busy={busy} onClick={() => void change()}>{hasPending ? 'Terminar de todos modos' : `${action} obra`}</Button>
        </div>
    </>
  );
  return (
    <Sheet open title="Cambiar estado" onClose={() => { if (!busy) onClose(); }}>
      <p>{name}</p>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <fieldset className="cc-choices">
        <legend>¿Qué quieres hacer?</legend>
        {options.map((one) => <label key={one} className="cc-choice"><input type="radio" name="status" checked={one === next} onChange={() => setNext(one)} />{targets[one].action}</label>)}
      </fieldset>
      {next === 'completed' ? <Pending id={id}>{rest}</Pending> : rest(false)}
    </Sheet>
  );
}

/** What already moved, so cancelling is not decided blind. */
function Collected({ id }: { id: string }) {
  const { data } = useLoad<{ cash: { in_cents: number; out_cents: number } }>(`/api/projects/${id}/summary`);
  if (!data || data.cash.in_cents <= 0) return null;
  return <p>La obra ya tiene cobros por {formatMxn(BigInt(data.cash.in_cents))}{data.cash.out_cents > 0 && ' y gastos registrados'}. Se conservan para tus reportes.</p>;
}

function Item({ icon, title, detail }: { icon: IconName; title: string; detail: string }) {
  return <><span className="cc-list__icon cc-tone--warning"><Icon name={icon} size={24} /></span><span><strong>{title}</strong><span className="cc-note cc-block">{detail}</span></span></>;
}

type Order = { id: string; folio: string | null };
/** What is still open. It warns, but does not stop: sometimes the work ends like this. */
function Pending({ id, children }: { id: string; children: (hasPending: boolean) => ReactNode }) {
  const summary = useLoad<{ physical_progress: string | null }>(`/api/projects/${id}/summary`);
  const accounts = useLoad<{ totals: { pending: { count: number; cents: number } } }>(`/api/receivables?project_id=${id}&view=pending&limit=1`);
  const orders = useLoad<{ data: Order[]; next_cursor: string | null }>(`/api/purchase-orders?project_id=${id}&status=to_receive&limit=5`);
  const all = [summary, accounts, orders];
  const isLoading = all.some((one) => one.status === undefined);
  const left: { icon: IconName; title: string; detail: string; href?: string }[] = [];
  const done = summary.data?.physical_progress ? Math.floor(Number(summary.data.physical_progress) * 100) : null;
  if (done !== null && done < 100) left.push({ icon: 'warning', title: `Ejecutado al ${done}%`, detail: `Falta el ${100 - done}% por ejecutar` });
  const owed = accounts.data?.totals.pending;
  if (owed && owed.count > 0) left.push({ icon: 'wallet', title: `Por cobrar ${formatMxn(BigInt(owed.cents))}`, detail: owed.count === 1 ? '1 cuenta' : `${owed.count} cuentas`, href: `/finanzas/cobro?obra=${id}` });
  const waiting = orders.data?.data ?? [];
  if (waiting.length > 0) left.push({ icon: 'cart', title: waiting.length === 1 ? '1 pedido por recibir' : `${waiting.length}${orders.data!.next_cursor ? ' o más' : ''} pedidos por recibir`, detail: waiting.map(({ folio }) => folio).join(', '), href: `/proyectos/${id}/pedidos` });
  return (
    <>
      {isLoading ? <LoadingList label="Revisando qué falta" /> : (
        <>
          {left.length > 0 && (
            <section className="cc-card cc-list" aria-label="Lo que falta">
              <h3>Antes de cerrar, falta esto:</h3>
              <ul>{left.filter(({ href }) => !href).map((one) => <li key={one.icon}><Item {...one} /></li>)}</ul>
              <ul className="cc-links">{left.map(({ href, ...one }) => href && <li key={one.icon}><Link href={href}><Item {...one} /><Icon name="chevron" /></Link></li>)}</ul>
            </section>
          )}
          {all.some((one) => !one.data) ? <Alert tone="warning">No pudimos revisar todo lo que falta.</Alert> : left.length === 0 && <Alert tone="success">No queda nada pendiente.</Alert>}
        </>
      )}
      {children(!isLoading && left.length > 0)}
    </>
  );
}
