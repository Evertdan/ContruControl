'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { QuoteStatus } from '../quote-status';

type Props = { quote: { id: string; folio: string | null; status: QuoteStatus; client_id: string | null }; canCreate: boolean; canChange: boolean; onClose: () => void; onDuplicate: () => void; onReject: () => void; onCancelled: () => void };

/** What is done less often with a quote. Each option appears only when the server will accept it. */
export function Options({ quote: { id, folio, status, client_id }, canCreate, canChange, onClose, onDuplicate, onReject, onCancelled }: Props) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [newId] = useState(() => crypto.randomUUID());
  const [isCancelling, setIsCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const close = () => { if (!busy) onClose(); };
  async function renew() {
    if (await send('POST', `/api/quotes/${id}/duplicate`, { id: newId, client_id })) router.push(`/cotizaciones/${newId}/editar`);
  }
  async function cancel() {
    if (await send('POST', `/api/quotes/${id}/cancel`, { reason })) onCancelled();
  }
  const row = (icon: IconName, label: string, detail: string, isRed = false) => (
    <><span className={`cc-list__icon cc-tone--${isRed ? 'error' : 'neutral'}`}><Icon name={icon} size={24} /></span><span><strong>{label}</strong><span className="cc-note">{detail}</span></span><Icon name="chevron" /></>
  );
  if (isCancelling) {
    return (
      <Sheet open title="Cancelar cotización" onClose={close}>
        <p>El enlace deja de funcionar y la cotización ya no se puede enviar. No se puede deshacer.</p>
        {problem && <Alert tone="error">{problem.message}</Alert>}
        <TextAreaField label="¿Por qué la cancelas?" rows={3} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
          <Button variant="danger" busy={busy} onClick={() => void cancel()}>Cancelar cotización</Button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet open title={folio ?? 'Borrador'} onClose={close}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <ul className="cc-links">
        <li><Link href={`/cotizaciones/${id}/cliente`}>{row('file', 'Ver PDF', 'Como lo recibe el cliente')}</Link></li>
        {canCreate && <li><button type="button" disabled={busy} onClick={onDuplicate}>{row('add', 'Duplicar', 'Crea un borrador igual')}</button></li>}
        {canCreate && status !== 'draft' && <li><button type="button" disabled={busy} onClick={() => void renew()}>{row('add', 'Crear nueva versión', 'La enviada no se edita')}</button></li>}
        {canChange && status === 'sent' && <li><button type="button" disabled={busy} onClick={onReject}>{row('close', 'Marcar como rechazada', 'Guarda el motivo', true)}</button></li>}
        {canChange && (status === 'draft' || status === 'sent') && <li><button type="button" disabled={busy} onClick={() => setIsCancelling(true)}>{row('close', 'Cancelar cotización', 'El enlace deja de funcionar', true)}</button></li>}
      </ul>
    </Sheet>
  );
}
