import { formatDay, todayIn } from '@/core/shared/dates';
import type { SavedLog } from '@/db/daily-logs';
import { drawCompany, drawFooters, ink, margin, readable, soft, startPdf, width, type Letterhead } from '@/lib/server/pdf';
import { incidentTypes, logTypes, results, weathers, type LogType, type Weather } from '../domain/daily-log';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

export type PrintedLog = Pick<SavedLog, 'type' | 'log_date' | 'weather' | 'workers_present' | 'status' | 'folio' | 'closed_at' | 'closer'> & {
  project_name: string; timezone: string; company: Letterhead;
  entries: Pick<SavedLog['entries'][number], 'kind' | 'description' | 'payload'>[]; notes: Pick<SavedLog['notes'][number], 'body' | 'author' | 'created_at'>[]; photos: string[];
};

const columns = [{ title: 'Actividad', x: 0, width: 280, align: 'left' }, { title: 'Lugar', x: 290, width: 120, align: 'right' }, { title: 'Avance', x: 420, width: 96, align: 'right' }] as const;
/** How far it got or, when that says more, what happened. */
const progressOf = ({ progress, result }: Record<string, unknown>) =>
  [progress !== null && progress !== undefined && `${Number((Number(progress) * 100).toFixed(2))}%`, result !== 'advanced' && results[result as keyof typeof results]].filter(Boolean).join(' · ') || results.advanced;

/** `photos` are the images already reduced, in their order. */
export function drawLog(saved: PrintedLog, photos: Buffer[], logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const name = saved.type === 'daily' ? 'Bitácora' : `Bitácora: ${logTypes[saved.type as LogType].toLowerCase()},`;
  const title = `${name} del ${formatDay(saved.log_date)}`;
  const { doc, done, style, line, room } = startPdf(`${title} · ${saved.project_name}`, saved.company.name);
  const log = readable(doc, saved);
  const moment = (at: string) => {
    const time = new Date(at);
    return [formatDay(todayIn(log.timezone, time)), new Intl.DateTimeFormat('en-GB', { timeZone: log.timezone, hour: '2-digit', minute: '2-digit' }).format(time)] as const;
  };

  const { top, end } = drawCompany(doc, log.company, logo);
  const right = { width: 220, align: 'right' } as const;
  style(12, ink, 'bold').text(log.project_name, margin + width - 220, top, right);
  style(9, soft).text(`${weathers[log.weather as Weather]} · ${log.workers_present} ${log.workers_present === 1 ? 'persona' : 'personas'}`, right);
  doc.text(log.folio ?? 'Borrador', right);
  style(18, ink, 'bold').text(title, margin, Math.max(end, doc.y) + 24, { width });
  doc.moveDown(0.8);

  const row = (cells: string[], weight: 'text' | 'bold', height: number) => {
    const y = doc.y;
    style(9.5, weight === 'bold' ? soft : ink, weight);
    columns.forEach(({ x, width: cell, align }, i) => doc.text(cells[i]!, margin + x, y + 7, { width: cell, align }));
    doc.y = y + height;
  };
  const header = () => { row(columns.map(({ title: one }) => one), 'bold', 26); line(doc.y, log.company.color, 1.5); };
  const activities = log.entries.filter(({ kind }) => kind === 'activity');
  if (activities.length > 0) { room(80); header(); }
  for (const { description, payload } of activities) {
    const cells = [description, String(payload.location ?? ''), progressOf(payload)];
    style(9.5);
    const height = Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: columns[i]!.width }))) + 14;
    if (room(height)) header();
    row(cells, 'text', height);
    line(doc.y);
  }

  // Two in each line, whole: cutting one could hide what it proves.
  const [side, tall] = [(width - 10) / 2, 170];
  for (let i = 0; i < photos.length; i += 2) {
    room(tall + 12);
    const y = doc.y + 12;
    photos.slice(i, i + 2).forEach((photo, place) => doc.image(photo, margin + place * (side + 10), y, { fit: [side, tall], align: 'center', valign: 'center' }));
    doc.y = y + tall;
  }

  const say = (label: string, text: string) => {
    room(40);
    style(10, ink, 'bold').text(`${label}: `, margin, doc.y + 10, { width, continued: true });
    style(10).text(text, { width });
  };
  const sentence = (...parts: unknown[]) => parts.filter(Boolean).map((part) => `${String(part).replace(/\.+$/, '')}.`).join(' ');
  for (const { kind, description, payload } of log.entries) {
    if (kind === 'material') say('Material', `${description}, ${payload.quantity} ${payload.unit}`);
    if (kind === 'incident') say('Incidente', sentence(incidentTypes[payload.type as keyof typeof incidentTypes], description, payload.resolution, !payload.resolution && (payload.resolved ? 'Resuelto' : 'Sin resolver')));
    if (kind === 'decision') say('Decisión', description);
  }
  const people = log.entries.filter(({ kind }) => kind === 'person').map(({ description }) => description);
  if (people.length > 0) say('Personal', people.join(', '));
  for (const { body, author, created_at } of log.notes) say(`Nota aclaratoria, ${[...moment(created_at), author].filter(Boolean).join(' ')}`, body);
  if (log.closed_at) {
    const [day, hour] = moment(log.closed_at);
    room(30);
    style(10).text(`Cerrada${log.closer ? ` por ${log.closer}` : ''} el ${day} a las ${hour}.`, margin, doc.y + 12, { width });
  }
  drawFooters(doc, log.company);
  doc.end();
  return done;
}
