import { expect, test } from 'vitest';
import type { Attention } from '@/db/dashboard';
import { closingNotice, noticeOf } from './notice';

const one: Attention = { kind: 'receivable', severity: 'warning', id: 'a', project_id: 'p', project_name: 'Casa García', title: 'Familia García', amount_cents: 30_044_00, date: '2026-01-29' };
const read = (change: Partial<Attention>, today = '2026-01-23') => { const { title, body, type, period } = noticeOf({ ...one, ...change }, today)!; return [type, title, body, period]; };

test('a collection says how close it is, and each step is another notice', () => {
  expect(read({})).toEqual(['receivables', 'Cobro próximo', 'Familia García · $30,044.00 · vence el 29 ene 2026', 'warning:2026-01-29']);
  expect(read({ severity: 'critical' }, '2026-01-29')).toEqual(['receivables', 'Cobro por vencer', 'Familia García · $30,044.00 · vence el 29 ene 2026', 'critical:2026-01-29']);
  expect(read({ severity: 'critical' }, '2026-01-30')).toEqual(['receivables', 'Cobro vencido', 'Familia García · $30,044.00 · venció el 29 ene 2026', 'critical:2026-01-29']);
});

test('the rest say what happened and where', () => {
  expect(read({ kind: 'budget', title: 'Cimentación', amount_cents: 3_500_00, date: null })).toEqual(['projects', 'Cimentación excede su presupuesto', 'Casa García · $3,500.00 arriba', 'over']);
  expect(read({ kind: 'progress', title: 'Físico 40 %, financiero 65 %', amount_cents: null, date: null })).toEqual(['projects', 'Avance desfasado', 'Casa García · Físico 40 %, financiero 65 %', 'progress']);
  expect(read({ kind: 'attendance', title: 'Casa García', amount_cents: null, date: '2026-01-23' })).toEqual(['attendance', 'Falta pasar lista', 'Casa García', '2026-01-23']);
  expect(read({ kind: 'approval', title: 'Renta de retroexcavadora', project_name: null })).toEqual(['approvals', 'Gasto por autorizar', 'Renta de retroexcavadora · $30,044.00', 'pending']);
  expect(read({ kind: 'stock', title: 'Cemento · -3 bulto en Bodega central', amount_cents: null, date: null })).toEqual(['stock', 'Existencia negativa', 'Cemento · -3 bulto en Bodega central', 'negative']);
  expect(read({ kind: 'low', title: 'Cemento · quedan 3 bulto', amount_cents: null, date: null })).toEqual(['stock', 'Material bajo', 'Cemento · quedan 3 bulto', 'low']);
  expect(noticeOf({ ...one, kind: 'correction' }, '2026-01-23')).toBeUndefined();
});

test('a closing is told when it is asked for, a week before and a day before', () => {
  const at = (more: Partial<Parameters<typeof closingNotice>[1]>) => { const { type, title, body, severity, period } = closingNotice('a', { closes_at: '2026-02-28T18:00:00Z', erases_on: '2026-02-28', step: 'asked', has_started: false, ...more }); return [type, severity, title, body, period]; };
  const body = 'Desde el 28 feb 2026 se borra todo lo que capturó la empresa, y las cuentas de las personas que no estén en otra. Descarga tu copia o cancela el cierre en Ajustes, «Datos y cierre».';
  expect(at({})).toEqual(['account', 'warning', 'Se pidió cerrar la cuenta', body, '2026-02-28T18:00:00Z:asked']);
  expect(at({ step: 'week' })).toEqual(['account', 'critical', 'En una semana o menos se borran tus datos', body, '2026-02-28T18:00:00Z:week']);
  expect(at({ step: 'last' })).toEqual(['account', 'critical', 'Último aviso: tus datos se van a borrar', body, '2026-02-28T18:00:00Z:last']);
  // With the erasing off there is no date.
  expect(at({ erases_on: null })).toEqual(['account', 'warning', 'Se pidió cerrar la cuenta', 'La cuenta queda en proceso de cierre. Por ahora no se borra nada: conservamos los datos y solo se borrarán después de un nuevo aviso. Puedes cancelar el cierre cuando quieras en Ajustes, «Datos y cierre».', '2026-02-28T18:00:00Z:asked']);
  expect(at({ step: 'last', has_started: true, erases_on: null }).slice(1, 4)).toEqual(['critical', 'El borrado de los datos ya empezó', 'Ya no se puede cancelar el cierre de la cuenta.']);
});
