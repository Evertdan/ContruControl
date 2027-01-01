import { expect, test } from 'vitest';
import type { Queued } from './queue';
import { maxBatchBytes, nextBatch, tooBigMessage } from './sync';

const one = (id: string, letters: number): Queued => ({ id, type: 'daily_log.upsert', created_at: '2026-12-31T10:00:00Z', depends_on: [], place: 1, state: 'pending', payload: { id, text: 'ñ'.repeat(letters) } });
const names = (queue: Queued[]) => queue.map(({ id }) => id);

test('a batch ends at fifty captures or before its bytes pass the limit, always in order', () => {
  const many = Array.from({ length: 60 }, (_, index) => one(`${index}`, 10));
  expect(names(nextBatch(many).batch)).toEqual(names(many.slice(0, 50)));
  // Each letter takes two bytes: counted by letters, the three would fit.
  const third = Math.ceil(maxBatchBytes / 5);
  expect(nextBatch([one('a', third), one('b', third), one('c', third), one('d', 1)])).toMatchObject({ batch: [{ id: 'a' }, { id: 'b' }], tooBig: undefined });
});

test('one that alone passes the limit waits for the ones before it, and then is named', () => {
  const big = one('big', maxBatchBytes);
  expect(nextBatch([one('a', 1), big])).toMatchObject({ batch: [{ id: 'a' }], tooBig: undefined });
  expect(nextBatch([big, one('a', 1)])).toMatchObject({ batch: [], tooBig: { id: 'big' } });
});

test('one that is too big only suggests what its kind allows, and says what is lost', () => {
  const said = (type: string, more = {}) => tooBigMessage({ type, payload: { id: 'a', ...more } });
  expect(said('transaction.create')).toContain('«Corregir gasto»');
  expect(said('purchase_order.upsert')).toContain('«Revisar pedido»');
  expect(said('daily_log.upsert', { type: 'daily' })).toContain('entra a Bitácoras');
  const lost = 'aquí no se puede corregir. Si la descartas, se pierde lo que capturaste.';
  for (const type of ['attendance.upsert', 'daily_log.note', 'quote.upsert', 'reception.create', 'stock_movement.create', 'equipment_event.create']) expect(said(type)).toContain(lost);
  expect(said('daily_log.upsert', { type: 'safety' })).toContain(lost);
});
