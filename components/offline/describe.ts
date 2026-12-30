import type { IconName } from '../ui/icon';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import type { Pending } from '@/lib/offline/pending';

type Described = { title: string; detail: string; icon: IconName };
type Payload = Record<string, string | undefined> & { total_cents?: number; entries?: unknown[] };
type Kind = { icon: IconName; /** The server gives it a folio when it arrives. */ hasFolio?: boolean; title: (payload: Payload) => string; detail?: (payload: Payload) => string | undefined };

const people = (total = 0) => (total === 1 ? '1 persona' : `${total} personas`);
const kinds: Record<string, Kind> = {
  'transaction.create': { icon: 'wallet', hasFolio: true, title: ({ total_cents }) => `Gasto · ${formatMxn(BigInt(total_cents ?? 0))}`, detail: ({ description }) => description },
  'attendance.upsert': { icon: 'people', title: ({ date }) => `Lista del ${formatDay(date!)}`, detail: ({ entries }) => people(entries?.length) },
  'daily_log.upsert': { icon: 'tasks', title: ({ log_date }) => `Bitácora del ${formatDay(log_date!)}` },
  'daily_log.close': { icon: 'tasks', hasFolio: true, title: () => 'Cierre de bitácora', detail: () => 'Se envía después de sus fotos' },
  'daily_log.note': { icon: 'tasks', title: () => 'Nota de bitácora', detail: ({ body }) => body },
  'quote.upsert': { icon: 'file', title: () => 'Cotización', detail: ({ title }) => title },
  'purchase_order.upsert': { icon: 'cart', title: () => 'Pedido' },
  'reception.create': { icon: 'truck', title: () => 'Entrega recibida' },
  'stock_movement.create': { icon: 'box', title: ({ type }) => (type === 'transfer' ? 'Traslado de material' : 'Uso de material') },
  'equipment_event.create': { icon: 'machine', title: ({ type }) => (type === 'failure' ? 'Falla de equipo' : 'Uso de equipo'), detail: ({ description }) => description },
};

/** The day of a moment, with the clock of this phone. */
export const momentDay = (moment: string) => { const at = new Date(moment); return formatDay(`${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`); };
/** "hoy 11:05", "ayer 17:40" or "26 ene 2026 17:40", with the clock of this phone. */
export function momentName(moment: string, now: Date): string {
  const at = new Date(moment);
  const day = (one: Date) => `${one.getFullYear()}-${String(one.getMonth() + 1).padStart(2, '0')}-${String(one.getDate()).padStart(2, '0')}`;
  const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${day(at) === day(now) ? 'hoy' : day(at) === day(before) ? 'ayer' : formatDay(day(at))} ${time}`;
}

const sizeName = (bytes: number) => `${Math.max(0.1, bytes / 1024 / 1024).toFixed(1)} MB`;

/** How a person recognizes something that has not been uploaded. */
export function describe({ operation, file }: Pending, projects: { id: string; name: string }[], now: Date): Described {
  if (file) {
    const isImage = file.type.startsWith('image/');
    return { icon: isImage ? 'receipt' : 'file', title: isImage ? (file.isReceipt ? 'Foto del ticket' : 'Foto') : file.name, detail: `${sizeName(file.size)} · se sube después de su registro` };
  }
  const payload = operation.payload as unknown as Payload;
  const kind = kinds[operation.type];
  const project = projects.find(({ id }) => id === payload.project_id)?.name;
  return { icon: kind?.icon ?? 'file', title: kind?.title(payload) ?? 'Registro', detail: [kind?.detail?.(payload), project, momentName(operation.created_at, now), kind?.hasFolio && 'Folio pendiente'].filter(Boolean).join(' · ') };
}
