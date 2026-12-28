'use client';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';
import { type LineArrived, readDelivery, readLine } from '@/core/orders/domain/delivery';
import { permissions } from '@/core/shared/permissions';
import type { Prepared } from '@/lib/offline/photos';
import { captureReception, type Expected } from '@/lib/offline/receptions';

type Props = { orderId: string; items: Expected[]; isClosed: boolean; onSaved: (operation: string) => void };
export function DeliveryForm({ orderId, items, isClosed, onSaved }: Props) {
  const { userId, organization: { role } } = useMember();
  const { store, syncNow } = useOffline();
  // The common case is one touch: everything that was missing arrived well.
  const [written, setWritten] = useState<Record<string, LineArrived>>(() => Object.fromEntries(items.map((one) => [one.id, { ok: one.pending_quantity === '0' ? '' : one.pending_quantity, damaged: '', reason: '' }])));
  const [notes, setNotes] = useState('');
  const [receiver, setReceiver] = useState(userId);
  const [files, setFiles] = useState<Prepared[]>([]);
  const [accepts, setAccepts] = useState(false);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [hasFailed, setHasFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const readings = items.map((one) => readLine(one, written[one.id]!));
  const isOver = isClosed || readings.some((one) => one.isOver);
  const isShort = !isOver && readings.some(({ missing }) => missing && missing !== '0');
  const change = (id: string, part: Partial<LineArrived>) => { setWritten((all) => ({ ...all, [id]: { ...all[id]!, ...part } })); setWrong({}); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !store) return;
    const read = readDelivery(items, written, accepts);
    if (isClosed && !accepts) read.wrong.items ??= 'Confirma que llegó después de cerrar el pedido.';
    setWrong(read.wrong);
    if (Object.keys(read.wrong).length > 0) return;
    setBusy(true);
    setHasFailed(false);
    try {
      const operation = await captureReception(store, { order_id: orderId, items: read.items, notes: notes.trim() || null, received_by: receiver }, files);
      syncNow();
      onSaved(operation);
    } catch {
      setHasFailed(true);
      setBusy(false);
    }
  }
  return (
    <form method="post" className="cc-form" onSubmit={submit} noValidate>
      {hasFailed && <Alert tone="error">No pudimos guardar la entrega en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      {wrong.items && <Alert tone="error">{wrong.items}</Alert>}
      {isClosed && <Alert tone="warning">Este pedido ya se cerró con faltantes. La entrega quedará por revisar.</Alert>}
      {items.map((one, place) => <Material key={one.id} item={one} written={written[one.id]!} missing={readings[place]!.missing} problem={wrong[one.id]} onChange={(part) => change(one.id, part)} />)}
      {isShort && <Alert tone="info">Algo queda por llegar: el pedido seguirá abierto.</Alert>}
      {isOver && <label className="cc-check"><input type="checkbox" checked={accepts} onChange={(event) => { setAccepts(event.target.checked); setWrong({}); }} /> {isClosed ? 'Sí, llegó después de cerrar el pedido' : 'Sí, llegó más de lo que faltaba. Quedará por revisar'}</label>}
      {permissions['team.manage'][role] && <Receiver value={receiver} onChange={setReceiver} />}
      <Receipts title="Foto o remisión" files={files} disabled={busy} onChange={setFiles} />
      <TextAreaField label="Nota (opcional)" rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
      <Button type="submit" busy={busy}>Confirmar entrega</Button>
    </form>
  );
}

type MaterialProps = { item: Expected; written: LineArrived; missing: string | undefined; problem: string | undefined; onChange: (part: Partial<LineArrived>) => void };
function Material({ item, written, missing, problem, onChange }: MaterialProps) {
  const isShort = missing !== undefined && missing !== '0';
  return (
    <section className="cc-card cc-section" aria-label={item.product_name}>
      <h2>{item.product_name}</h2>
      <p className="cc-note">{item.pending_quantity === '0' ? 'Ya llegó completo' : `Faltan ${item.pending_quantity} ${item.unit}`}</p>
      <div className="cc-pair">
        <TextField label="En buen estado" inputMode="decimal" autoComplete="off" value={written.ok} error={problem} onChange={(event) => onChange({ ok: event.target.value })} />
        <TextField label="Dañado" inputMode="decimal" autoComplete="off" value={written.damaged} onChange={(event) => onChange({ damaged: event.target.value })} />
      </div>
      {isShort && <p role="status">Falta {missing} {item.unit}.</p>}
      {(isShort || written.damaged) && <TextField label="Motivo (opcional)" maxLength={500} value={written.reason} onChange={(event) => onChange({ reason: event.target.value })} />}
    </section>
  );
}

/** Without a signal it is whoever captures it: the team is not kept in the phone. */
function Receiver({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useLoad<{ items: { user_id: string | null; name: string }[] }>('/api/settings/team');
  const people = data?.items.filter((one): one is { user_id: string; name: string } => Boolean(one.user_id)) ?? [];
  if (people.length < 2) return null;
  return (
    <SelectField label="Recibió" value={value} onChange={(event) => onChange(event.target.value)}>
      {people.map((one) => <option key={one.user_id} value={one.user_id}>{one.name}</option>)}
    </SelectField>
  );
}
