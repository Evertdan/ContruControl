import { expect, test } from 'vitest';
import { batchSize } from '@/core/sync/domain/protocol';
import { readJson } from './read-json';

const read = (body: string | ReadableStream<Uint8Array>, maxBytes?: number) => readJson(new Request('https://app.test/', { method: 'POST', body, duplex: 'half' } as RequestInit), maxBytes);

test('reads what fits, counted in bytes, and refuses the rest', async () => {
  expect(await read('{"a":"ñ"}', 10)).toEqual({ a: 'ñ' });
  for (const [body, max] of [['{"a":"ññ"}', 11], ['', 10], ['{', 10], ['{"a":"\\u0000"}', 100]] as const) await expect(read(body, max)).rejects.toMatchObject({ code: 'INVALID_JSON' });
});

test('stops reading as soon as it passes the limit', async () => {
  let sent = 0;
  // Long and not endless: without the limit, it would take all the memory.
  const long = new ReadableStream<Uint8Array>({ pull(controller) { sent += 1; controller.enqueue(new Uint8Array(1024).fill(32)); if (sent === 100) controller.close(); } });
  await expect(read(long, 10 * 1024)).rejects.toMatchObject({ code: 'INVALID_JSON' });
  expect(sent).toBeLessThan(20);
});

test('a full batch of a phone fits: all of them quotes of a hundred and fifty long concepts', async () => {
  const id = crypto.randomUUID();
  const item = { id, concept_id: id, name: 'Concepto con acentos y ñ '.repeat(8), category: 'Cimentación', unit: 'm²', quantity: '1234.5678', quantity_is_manual: true, unit_cost_cents: 123_456_789 };
  const batch = { operations: Array.from({ length: batchSize }, () => ({ id, type: 'quote.upsert', created_at: new Date().toISOString(), depends_on: [id], payload: { id, notes: 'a'.repeat(2000), items: Array.from({ length: 150 }, () => item) } })) };
  expect(Buffer.byteLength(JSON.stringify(batch))).toBeGreaterThan(3 * 1024 * 1024);
  expect(await read(JSON.stringify(batch))).toEqual(batch);
});
