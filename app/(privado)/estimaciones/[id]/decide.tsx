'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextAreaField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { permissions, reaches } from '@/core/shared/permissions';
import type { Estimate } from '../estimate';

type Step = 'send' | 'approve' | 'reject' | 'reopen' | 'cancel';
const asks = {
  send: { title: '¿Enviar a firma?', confirm: 'Enviar', detail: 'Toma su folio y ya no se edita. Para corregirla, tendrás que regresarla a borrador.' },
  approve: { title: '¿El cliente la aprobó?', confirm: 'Sí, la aprobó', detail: 'Se crea la cuenta por cobrar.' },
  reopen: { title: '¿Regresar a borrador?', confirm: 'Regresar a borrador', detail: 'Se anulan las firmas: habrá que firmar de nuevo.' },
};
const reasons = {
  reject: { title: 'Rechazar estimación', confirm: 'Marcar rechazada', detail: 'Escribe qué pidió corregir el cliente.' },
  cancel: { title: 'Cancelar estimación', confirm: 'Cancelar estimación', detail: 'El avance y el anticipo que ocupaba quedan libres. No se puede deshacer.' },
};

/** Collecting what was approved: beside the title of a desktop, among the next steps of a phone. */
export function CollectLink({ estimate: { status, receivable_id }, isShort = false }: { estimate: Estimate; isShort?: boolean }) {
  const { organization: { role } } = useMember();
  if (status !== 'approved' || !receivable_id || !permissions['income.create'][role]) return null;
  return <Link className="cc-btn cc-btn--primary" href={`/finanzas/cobro/${receivable_id}/registrar`}>{isShort ? 'Cobrar' : <><Icon name="wallet" />Registrar cobro</>}</Link>;
}

/** The next steps of an estimate, for who runs the project. The server checks each one again. */
export function Decide({ estimate, isCancelling, onAsked, onChange }: { estimate: Estimate; /** It was opened to cancel it. */ isCancelling: boolean; onAsked: () => void; onChange: () => void }) {
  const { userId, organization } = useMember();
  const { busy, problem, send } = useSend();
  const [step, setStep] = useState<Step | undefined>(isCancelling && estimate.status !== 'cancelled' ? 'cancel' : undefined);
  const [reason, setReason] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  // Until the new state arrives, these steps are those of the old one.
  const [isOld, setIsOld] = useState(false);
  const { id, version, status, project_id, created_by, signatures, signed_pdf_file_id } = estimate;
  const person = { userId, role: organization.role, projectIds: organization.project_ids };
  const canManage = Boolean(permissions['estimate.send'][organization.role]);
  const canEdit = status === 'draft' && reaches(person, 'estimate.update', { projectId: project_id, createdBy: created_by });
  const isSigned = signatures.length === 2 || Boolean(signed_pdf_file_id);
  const close = () => { if (isCancelling) onAsked(); setStep(undefined); setReason(''); setIsMissing(false); };
  async function run(chosen: Step) {
    const why = reason.trim();
    if (chosen in reasons && why.length < 3) return setIsMissing(true);
    const body = { send: { version }, approve: { version, decision: 'approved' }, reject: { version, decision: 'rejected', reason: why }, reopen: { version }, cancel: { version, reason: why } }[chosen];
    const done = await send('POST', `/api/estimates/${id}/${chosen === 'approve' || chosen === 'reject' ? 'decide' : chosen}`, body);
    if (done) {
      setIsOld(true);
      onChange();
    }
    if (done || !(chosen in reasons)) close();
  }
  const ask = step && step in asks ? (step as keyof typeof asks) : undefined;
  const why = step && step in reasons ? (step as keyof typeof reasons) : undefined;
  if (!canManage && !canEdit) return null;
  return (
    <>
      {problem && !why && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' ? <Button variant="tertiary" onClick={onChange}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      <div className="cc-row">
        {canManage && status === 'draft' && <Button disabled={isOld} onClick={() => setStep('send')}>Enviar a firma</Button>}
        {canManage && status === 'sent' && isSigned && <Button disabled={isOld} onClick={() => setStep('approve')}>Aprobada</Button>}
        {canManage && status === 'sent' && !isSigned && <Link className="cc-btn cc-btn--primary" href={`/estimaciones/${id}/firmar`}>Firmar</Link>}
        {canEdit && <Link className="cc-btn cc-btn--secondary" href={`/estimaciones/${id}/editar`}>Editar</Link>}
        {canManage && status === 'sent' && <Button variant="secondary" disabled={isOld} onClick={() => setStep('reject')}>Rechazada</Button>}
        {canManage && (status === 'sent' || status === 'rejected') && <Button variant="secondary" disabled={isOld} onClick={() => setStep('reopen')}>Corregir</Button>}
        {canManage && status !== 'cancelled' && <Button variant="tertiary" disabled={isOld} onClick={() => setStep('cancel')}>Cancelar estimación</Button>}
      </div>
      <ConfirmDialog open={Boolean(ask)} title={ask ? asks[ask].title : ''} confirm={ask ? asks[ask].confirm : ''} danger={false} busy={busy} onConfirm={() => { if (ask) void run(ask); }} onClose={close}>
        <p>{ask && asks[ask].detail}</p>
      </ConfirmDialog>
      {why && (
        <Sheet open title={reasons[why].title} onClose={() => { if (!busy) close(); }}>
          {problem && <Alert tone="error">{problem.message}</Alert>}
          <p>{reasons[why].detail}</p>
          <TextAreaField label="Motivo" rows={3} maxLength={500} value={reason} error={isMissing ? 'Escribe el motivo, de al menos 3 letras.' : problem?.fields.reason} onChange={(event) => { setReason(event.target.value); setIsMissing(false); }} />
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={close}>Volver</Button>
            <Button variant="danger" busy={busy} onClick={() => void run(why)}>{reasons[why].confirm}</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}
