'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { permissions, type Role } from '@/core/shared/permissions';
import { money } from '../movement-status';
import type { Detail } from './movement-detail';

const firstName = (name: string | null) => name?.split(/\s+/)[0] ?? 'quien lo registró';

/** Nobody approves their own expense, except an Admin. A manager only reaches what belongs to a project and is under their limit. */
export const canDecide = ({ type, status, created_by, required_approver, project_id }: Detail, { userId, role }: { userId: string; role: Role }): boolean =>
  type === 'expense' && status === 'pending' && (role === 'admin' || (role === 'manager' && required_approver === 'manager' && created_by !== userId && project_id !== null));

/** What approving it does to its line of the budget, with what it will cost. */
export function Impact({ movement: { budget_line: line, total_cents, cost_cents = total_cents } }: { movement: Detail }) {
  if (!line) return null;
  const [over, after] = [line.spent_cents - line.budget_cents, line.spent_cents + cost_cents - line.budget_cents];
  return (
    <section className="cc-card cc-section" aria-labelledby="impact">
      <h2 id="impact">Impacto en {line.name}</h2>
      <dl className="cc-facts">
        <div><dt>Presupuesto</dt><dd>{money(line.budget_cents)}</dd></div>
        <div><dt>Ejercido</dt><dd>{money(line.spent_cents)}</dd></div>
        <div><dt>{over > 0 ? 'Ya excedida por' : 'Disponible'}</dt><dd>{money(Math.abs(over))}</dd></div>
      </dl>
      {over > 0 ? <Alert tone="error">Con este gasto subirá más.</Alert> : after > 0 && <Alert tone="warning">Con este gasto se excederá por {money(after)}.</Alert>}
    </section>
  );
}

const reasons = ['Precio alto', 'Falta comprobante', 'No corresponde', 'Otro'];
type Props = { onDone: (notice: string, isApproval?: boolean) => void; onReload: () => void };
/** The buttons go at the bottom of a phone and beside the title of a desktop, so they come apart from the panel. */
export function useDecision(movement: Detail | undefined, { onDone, onReload }: Props) {
  const { busy, problem, send, forget } = useSend();
  const [isRejecting, setIsRejecting] = useState(false);
  const [kind, setKind] = useState<string>();
  const [note, setNote] = useState('');
  if (!movement) return {};
  const { id, version, description, total_cents, names } = movement;
  const who = firstName(names.author);
  async function decide(answer: { decision: 'approved' } | { decision: 'rejected'; reason: string }) {
    if (!(await send('POST', `/api/transactions/${id}/decide`, { version, ...answer }))) return;
    setIsRejecting(false);
    onDone(answer.decision === 'approved' ? `Gasto autorizado.${names.project ? ` Se cargó a ${names.project}.` : ''}` : `Rechazamos el gasto. ${who} verá el motivo y podrá corregirlo.`, answer.decision === 'approved');
  }
  const reason = [kind !== 'Otro' && kind, note.trim()].filter(Boolean).join(': ');
  const isOld = problem?.code === 'VERSION_CONFLICT' || problem?.code === 'INVALID_TRANSITION';
  const failure = problem && <Alert tone="error" action={isOld && <Button variant="tertiary" onClick={() => { setIsRejecting(false); forget(); onReload(); }}>Ver los datos actuales</Button>}>{problem.message}</Alert>;
  const buttons = (
    <>
      <Button variant="secondary" disabled={busy} onClick={() => { forget(); setIsRejecting(true); }}>Rechazar</Button>
      <Button busy={busy && !isRejecting} onClick={() => void decide({ decision: 'approved' })}>Autorizar</Button>
    </>
  );
  const panel = isRejecting ? (
    <Sheet open title="Rechazar gasto" onClose={() => { if (!busy) setIsRejecting(false); }}>
      {failure}
      <p>{description}, {money(total_cents)}. {who} verá el motivo y podrá corregirlo.</p>
      <fieldset className="cc-choices">
        <legend>Motivo</legend>
        <div className="cc-options">{reasons.map((one) => <label key={one} className="cc-choice"><input type="radio" name="reason" checked={kind === one} onChange={() => setKind(one)} />{one}</label>)}</div>
      </fieldset>
      <TextAreaField label={`Mensaje para ${who}`} rows={3} maxLength={400} value={note} error={problem?.fields.reason} onChange={(event) => setNote(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={() => setIsRejecting(false)}>Volver</Button>
        <Button variant="danger" busy={busy} onClick={() => void decide({ decision: 'rejected', reason })}>Rechazar gasto</Button>
      </div>
    </Sheet>
  ) : failure;
  return { buttons, panel };
}

const wrongs = { amount: 'Importe', project: 'Obra', budget_category: 'Partida', receipt: 'Comprobante' } as const;
/** The approved one is cancelled and a copy waits for whoever captured it. */
export function RequestCorrection({ movement: { id, version, names }, onClose, onDone, onReload }: Props & { movement: Detail; onClose: () => void }) {
  const { busy, problem, send } = useSend();
  const [wrong, setWrong] = useState<keyof typeof wrongs>();
  const [note, setNote] = useState('');
  const who = firstName(names.author);
  async function ask() {
    if (await send('POST', `/api/transactions/${id}/request-correction`, { version, wrong, ...(note.trim() && { note }) })) onDone(`Le pedimos a ${who} que lo corrija. Este gasto ya no cuenta y su copia espera la corrección.`);
  }
  return (
    <Sheet open title="Pedir corrección" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <fieldset className="cc-choices">
        <legend>¿Qué está mal?</legend>
        <div className="cc-options">{Object.entries(wrongs).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="wrong" checked={wrong === value} onChange={() => setWrong(value as keyof typeof wrongs)} />{label}</label>)}</div>
        {problem?.fields.wrong && <p className="cc-field__error" role="alert">{problem.fields.wrong}</p>}
      </fieldset>
      <TextAreaField label={`Mensaje para ${who} (opcional)`} rows={3} maxLength={500} value={note} error={problem?.fields.note} onChange={(event) => setNote(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
        <Button busy={busy} onClick={() => void ask()}>Enviar</Button>
      </div>
    </Sheet>
  );
}

/** Only what this person can ask: over their limit, a manager leaves it to an Admin. */
export const canAskCorrection = ({ type, status, total_cents, project_id }: Detail, role: Role, limit: number): boolean =>
  type === 'expense' && status === 'approved' && (role === 'admin' || (role === 'manager' && project_id !== null && total_cents <= limit));

/** A rejected one goes back through whoever captured it. One that still waits is only edited by who keeps the books. */
export function correctionOf({ type, status, created_by, source_type }: Detail, { userId, role }: { userId: string; role: Role }): 'resubmit' | 'edit' | undefined {
  if (type !== 'expense' || source_type !== 'direct') return undefined;
  const scope = permissions['expense.resubmit'][role];
  if (status === 'rejected' && (scope === 'organization' || (scope === 'own' && created_by === userId))) return 'resubmit';
  return status === 'pending' && permissions['expense.update'][role] ? 'edit' : undefined;
}
