import sharp from 'sharp';
import { extractImages, extractText } from 'unpdf';
import { expect, test } from 'vitest';
import { drawLog, type PrintedLog } from './draw-log';

const activity = (description: string, payload = {}) => ({ kind: 'activity', description, payload: { progress: '0.3', location: 'Planta baja', result: 'advanced', ...payload } });
const log: PrintedLog = {
  type: 'daily', log_date: '2026-01-26', weather: 'rainy', workers_present: 6, status: 'closed', folio: 'BIT-2026-0007', closed_at: '2026-01-27T00:05:00Z', closer: 'Luis Hernández', project_name: 'Casa García', timezone: 'America/Mexico_City',
  company: { name: 'Constructora López', rfc: null, phone: '7715550100', address: null, header: null, footer: null, color: '#F58220', logo_key: null },
  entries: [
    activity('Instalación eléctrica'), activity('Colado de losa', { progress: null, location: 'Segundo nivel', result: 'suspended' }),
    { kind: 'incident', description: 'Falla en bomba de agua.', payload: { type: 'technical', resolved: true, resolution: 'Se resolvió con equipo rentado.' } },
    { kind: 'material', description: 'Cemento', payload: { quantity: '50', unit: 'bultos' } }, { kind: 'decision', description: 'Se cambió de proveedor.', payload: {} },
    { kind: 'person', description: 'Ana', payload: {} }, { kind: 'person', description: 'Luis', payload: {} },
  ],
  notes: [{ body: 'El equipo rentado llegó a las 11:30, no a las 10:00.', author: 'Luis Hernández', created_at: '2026-01-27T14:10:00Z' }], photos: [],
};
const read = async (change: Partial<PrintedLog> = {}, photos: Buffer[] = []) => {
  const bytes = await drawLog({ ...log, ...change }, photos);
  const { totalPages, text } = await extractText(bytes.slice(), { mergePages: false });
  return { bytes, totalPages, text: text.join(' ').replace(/\s+/g, ' ') };
};

test('has what happened, the notes, the folio and who closed it, in the time of the company', async () => {
  const { totalPages, text } = await read();
  expect(totalPages).toBe(1);
  for (const part of ['Constructora López', 'Casa García', 'Lluvia · 6 personas', 'BIT-2026-0007', 'Bitácora del 26 ene 2026', 'Instalación eléctrica Planta baja 30%', 'Colado de losa Segundo nivel Suspendido', 'Incidente: Problema técnico. Falla en bomba de agua. Se resolvió con equipo rentado.',
    'Material: Cemento, 50 bultos', 'Decisión: Se cambió de proveedor.', 'Personal: Ana, Luis', 'Nota aclaratoria, 27 ene 2026 08:10 Luis Hernández: El equipo rentado llegó a las 11:30, no a las 10:00.', 'Cerrada por Luis Hernández el 26 ene 2026 a las 18:05.', '771 555 0100']) expect(text).toContain(part);
});

test('a draft says so, and another kind of log has its name', async () => {
  const { text } = await read({ type: 'visit', status: 'draft', folio: null, closed_at: null, closer: null, notes: [], entries: [], workers_present: 1 });
  for (const part of ['Borrador', 'Bitácora: visita, del 26 ene 2026', '1 persona']) expect(text).toContain(part);
  expect(text).not.toMatch(/Cerrada|Actividad|Nota/);
});

test('twenty photos and two hundred entries fit in as many pages as they need', async () => {
  const photo = await sharp({ create: { width: 400, height: 300, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  const { bytes, totalPages, text } = await read({ entries: Array.from({ length: 200 }, (_, i) => activity(`Actividad número ${i} fin`)) }, Array(20).fill(photo));
  for (let i = 0; i < 200; i += 1) expect(text).toContain(`Actividad número ${i} fin`);
  let images = 0;
  for (let page = 1; page <= totalPages; page += 1) images += (await extractImages(bytes.slice(), page)).length;
  expect(images).toBe(20);
});
