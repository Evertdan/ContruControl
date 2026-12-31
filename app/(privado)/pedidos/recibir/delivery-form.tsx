'use client';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';
import { type LineArrived, readDelivery, readLine } from '@/core/orders/domain/delivery';
import { lacking, measure } from '@/core/shared/measure';
import { permissions } from '@/core/shared/permissions';
import type { Prepared } from '@/lib/offline/photos';
import { captureReception, type Expected } from '@/lib/offline/receptions';

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the panel over an order adds: it knows where the material goes and which product each line is. */
export type Panel = { place: string; lines: { id: string; product_id: string }[]; onCancel: () => void };
type Props = { orderId: string; items: Expected[]; isClosed: boolean; panel?: Panel; onSaved: (operation: string) => void };
export function DeliveryForm({ orderId, items, isClosed, panel, onSaved }: Props) {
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
  const [isDamaged, setIsDamaged] = useState(false);
  const readings = items.map((one) => readLine(one, written[one.id]!));
  const isOver = isClosed || readings.some((one) => one.isOver);
  const isShort = !isOver && readings.some(({ missing }) => missing && missing !== '0');
  const change = (id: string, part: Partial<LineArrived>) => { setWritten((all) => ({ ...all, [id]: { ...all[id]!, ...part } })); setWrong({}); };

  // What is hidden must not be sent.
  const sayCondition = (damaged: boolean) => {
    setIsDamaged(damaged);
    if (!damaged) setWritten((all) => Object.fromEntries(Object.entries(all).map(([id, one]) => [id, { ...one, damaged: '' }])));
    setWrong({});
  };
  const materials = items.map((one, place) => <Material key={one.id} item={one} written={written[one.id]!} missing={readings[place]!.missing} problem={wrong[one.id]} inPanel={Boolean(panel)} isDamaged={isDamaged} onChange={(part) => change(one.id, part)} />);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !store) return;
    const read = readDelivery(items, written, accepts);
    if (isClosed && !accepts) read.wrong.items ??= 'Confirma que llegó después de cerrar el pedido.';
    if (isDamaged && !read.items.some(({ damaged_quantity }) => Number(damaged_quantity) > 0)) read.wrong.items ??= 'Escribe cuánto llegó dañado, o elige «Sí».';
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
      {panel ? <div className="cc-pair cc-pair--short cc-pair--top">{materials}</div> : materials}
      {isShort && <Alert tone="info">Algo queda por llegar: el pedido seguirá abierto.</Alert>}
      {isOver && <label className="cc-check"><input type="checkbox" checked={accepts} onChange={(event) => { setAccepts(event.target.checked); setWrong({}); }} /> {isClosed ? 'Sí, llegó después de cerrar el pedido' : 'Sí, llegó más de lo que faltaba. Quedará por revisar'}</label>}
      {permissions['team.manage'][role] && <Receiver value={receiver} onChange={setReceiver} />}
      {panel && (
        <fieldset className="cc-choices">
          <legend>¿Llegó en buen estado?</legend>
          <div className="cc-options cc-options--two">
            {([['Sí', false], ['Con daños', true]] as const).map(([label, value]) => <label key={label} className="cc-choice"><input type="radio" name="condition" checked={isDamaged === value} onChange={() => sayCondition(value)} />{label}</label>)}
          </div>
        </fieldset>
      )}
      <Receipts title="Foto o remisión" files={files} disabled={busy} onChange={setFiles} />
      <TextAreaField label="Nota (opcional)" rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
      {panel ? (
        <>
          <Effect panel={panel} arriving={items.filter((_, place) => Number(readings[place]!.ok) > 0)} />
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={panel.onCancel}>Cancelar</Button>
            <Button type="submit" busy={busy}>Registrar</Button>
          </div>
        </>
      ) : <Button type="submit" busy={busy}>Confirmar entrega</Button>}
    </form>
  );
}

type MaterialProps = { item: Expected; written: LineArrived; missing: string | undefined; problem: string | undefined; inPanel: boolean; isDamaged: boolean; onChange: (part: Partial<LineArrived>) => void };
function Material({ item, written, missing, problem, inPanel, isDamaged, onChange }: MaterialProps) {
  const isShort = missing !== undefined && missing !== '0';
  const left = item.pending_quantity === '0' ? 'Ya llegó completo' : capital(lacking(item.pending_quantity, item.unit));
  // A panel names the material in each field and says what was ordered below it; a page has a card for each one.
  const ordered = `Pediste ${measure(item.quantity, item.unit)}${item.pending_quantity === item.quantity ? '' : ` · ${left.toLowerCase()}`}`;
  const good = <TextField label={inPanel ? `${item.product_name}, ${isDamaged ? 'en buen estado' : 'llegó'}` : 'En buen estado'} hint={inPanel ? ordered : undefined} inputMode="decimal" autoComplete="off" value={written.ok} error={problem} onChange={(event) => onChange({ ok: event.target.value })} />;
  const damaged = <TextField label={inPanel ? `${item.product_name}, dañado` : 'Dañado'} inputMode="decimal" autoComplete="off" value={written.damaged} onChange={(event) => onChange({ damaged: event.target.value })} />;
  return (
    <section className={inPanel ? 'cc-stack' : 'cc-card cc-section'} aria-label={item.product_name}>
      {inPanel ? <>{good}{isDamaged && damaged}</> : (
        <>
          <h2>{item.product_name}</h2>
          <p className="cc-note">{left}</p>
          <div className="cc-pair">{good}{damaged}</div>
        </>
      )}
      {isShort && <p role="status">{capital(lacking(missing, item.unit))}.</p>}
      {(isShort || written.damaged) && <TextField label="Motivo (opcional)" maxLength={500} value={written.reason} onChange={(event) => onChange({ reason: event.target.value })} />}
    </section>
  );
}

/** What the server will do with what is written: only what arrived well moves the stock of a linked material, and only what was missing is owed. */
function Effect({ panel: { place, lines }, arriving }: { panel: Panel; arriving: Expected[] }) {
  const products = useRecords<{ id: string; material_id: string | null }>('product');
  if (!products || arriving.length === 0) return null;
  const isLinked = ({ id }: Expected) => products.some((product) => product.material_id && product.id === lines.find((line) => line.id === id)?.product_id);
  const outside = arriving.filter((one) => !isLinked(one)).map((one) => one.product_name);
  const enters = outside.length < arriving.length ? `Entra al inventario de ${place}` : '';
  const owes = arriving.some((one) => one.pending_quantity !== '0') ? 'crea la cuenta por pagar' : '';
  const said = enters && owes ? `${enters} y ${owes}.` : enters ? `${enters}.` : owes ? 'Crea la cuenta por pagar.' : '';
  const not = outside.length > 0 ? `No mueve el inventario: ${outside.join(', ')}.` : '';
  return <Alert tone="info">{[said, not].filter(Boolean).join(' ')}</Alert>;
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
