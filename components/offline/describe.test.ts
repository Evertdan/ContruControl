import { expect, test } from 'vitest';
import type { Pending } from '@/lib/offline/pending';
import { describe, momentName } from './describe';

const now = new Date(2026, 0, 27, 14, 0);
const operation = (type: string, payload: object) => ({ id: 'o', operation: { id: 'o', type, payload, created_at: new Date(2026, 0, 26, 17, 40).toISOString() } }) as unknown as Pending;
const projects = [{ id: 'p', name: 'Casa García' }];

test('a moment is named from today', () => {
  expect([momentName(new Date(2026, 0, 27, 9, 5).toISOString(), now), momentName(new Date(2026, 0, 26, 23, 59).toISOString(), now), momentName(new Date(2025, 11, 31, 8, 0).toISOString(), now)]).toEqual(['hoy 09:05', 'ayer 23:59', '31 dic 2025 08:00']);
});

test('each capture is recognized by what the person wrote', () => {
  expect(describe(operation('transaction.create', { total_cents: 1_250_00, description: 'Grava y arena', project_id: 'p' }), projects, now)).toEqual({ icon: 'wallet', title: 'Gasto · $1,250.00', detail: 'Grava y arena · Casa García · ayer 17:40 · Folio pendiente' });
  // The server numbers it when it closes the log.
  expect(describe(operation('daily_log.close', { project_id: 'p' }), projects, now).detail).toBe('Se envía después de sus fotos · Casa García · ayer 17:40 · Folio pendiente');
  expect(describe(operation('attendance.upsert', { date: '2026-01-26', entries: [1], project_id: 'other' }), projects, now)).toMatchObject({ title: 'Lista del 26 ene 2026', detail: '1 persona · ayer 17:40' });
  expect(describe(operation('something.new', {}), projects, now)).toMatchObject({ title: 'Registro' });
  const file = { id: 'f', name: 'factura.xml', type: 'application/xml', size: 629_146, owner: 'o', isReceipt: true, error: undefined } as const;
  expect(describe({ id: 'f', file }, [], now)).toMatchObject({ title: 'factura.xml', detail: '0.6 MB · se sube después de su registro' });
  expect(describe({ id: 'f', file: { ...file, type: 'image/jpeg' } }, [], now).title).toBe('Foto del ticket');
});
