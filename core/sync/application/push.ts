import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { closeCaptured, noteCaptured } from '@/core/daily-logs/application/close-log';
import { saveLog } from '@/core/daily-logs/application/daily-logs';
import { registerCaptured } from '@/core/equipment/application/events';
import { createExpense } from '@/core/finance/application/expenses';
import { moveCaptured } from '@/core/inventory/application/move';
import { saveCapturedOrder } from '@/core/orders/application/orders';
import { receiveCaptured } from '@/core/orders/application/receive-order';
import { saveDay } from '@/core/people/application/attendance';
import { createQuote, editQuote } from '@/core/quotes/application/quotes';
import { AppError } from '@/core/shared/errors';
import { asOf } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { findOperation, lockOperation, saveOperation } from '@/db/sync';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { log } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';
import { batchSize, schemaVersion, type Result, type SavedResult } from '../domain/protocol';

/** The server also accepts the version before. */
const oldest = Math.max(1, schemaVersion - 1);

type Payload = Record<string, unknown> & { id: string };
type Saved = { id: string; version?: number; folio?: string | null; is_seen?: boolean };

/** Each type runs the same use case as its route. A module adds here what can be captured without a signal. */
const operations: Record<string, (person: AuthContext, payload: Payload, db: Database, deviceId: string) => Promise<Saved>> = {
  'quote.upsert': async (person, payload, db) => {
    if (payload.version === undefined) return (await createQuote(person, payload, db)).record;
    const { id, ...changes } = payload;
    return editQuote(person, id, changes, db);
  },
  // The list has no record of its own, so its id only names the capture.
  'attendance.upsert': async (person, { id, ...list }, db, deviceId) => { await saveDay(person, list, db, deviceId); return { id }; },
  // The answer has the id of the log that was already there, when this one joined it.
  'daily_log.upsert': (person, payload, db, deviceId) => saveLog(person, payload, db, deviceId).then(({ record, isSeen }) => ({ ...record, is_seen: isSeen || undefined })),
  'daily_log.close': closeCaptured,
  'daily_log.note': async (person, payload, db) => (await noteCaptured(person, payload, db)).record,
  'purchase_order.upsert': saveCapturedOrder,
  'reception.create': receiveCaptured,
  'stock_movement.create': moveCaptured,
  'equipment_event.create': registerCaptured,
  'transaction.create': async (person, payload, db) => (await createExpense(person, payload, db)).record,
};

const id = z.uuid().toLowerCase();
const envelope = z.object({
  device_id: z.string().min(1).max(100),
  // Whose queue it is. Another person can sign in on this phone while it is being sent.
  user_id: z.string(),
  organization_id: z.string(),
  operations: z.array(z.looseObject({ id })).max(batchSize).refine((list) => new Set(list.map((one) => one.id)).size === list.length),
});
const operation = z.object({ id, type: z.string(), created_at: z.iso.datetime({ offset: true }), depends_on: z.array(id).max(50).default([]), payload: z.looseObject({ id }) });
type Operation = z.infer<typeof operation>;

/** The same data gives the same text, whatever order its names come in. */
const canonical = (value: unknown): string => JSON.stringify(value, (_, part) => (part && typeof part === 'object' && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))) : part));

const refused = ({ code, message, fields }: AppError): SavedResult => ({ status: 'rejected', error: { code, message, fields } });
const reused: SavedResult = refused(new AppError('IDEMPOTENCY_CONFLICT', 'Esta captura ya se envió con otros datos.'));
/** Ends the transaction without saving anything, with this answer. */
class Unsaved extends Error {
  readonly result: Result;
  constructor(result: Result) {
    super('unsaved');
    this.result = result;
  }
}

/** Saves the record and the result of the operation together, or neither of them. */
async function run(person: AuthContext, deviceId: string, { id: operationId, type, payload }: Operation, db: Database): Promise<Result> {
  const { organizationId, userId } = person;
  const hash = createHash('sha256').update(canonical([type, payload])).digest('hex');
  return withOrganization(db, organizationId, async (tx) => {
    await lockOperation(tx, operationId);
    const before = await findOperation(tx, operationId);
    if (before) return { id: operationId, ...(before.user_id === userId && before.payload_hash === hash ? before.result : reused) };
    // A refusal undoes only the use case, so its result can still be saved.
    const result = await tx.transaction((inner) => operations[type]!(person, payload, inner as unknown as Database, deviceId)).then(
      ({ id: recordId, version, folio, is_seen }): SavedResult => ({ status: 'applied', record: { id: recordId, version, folio: folio ?? undefined, is_seen } }),
      (error) => {
        if (!(error instanceof AppError) || error.code === 'RATE_LIMITED') throw error;
        if (error.code === 'VERSION_CONFLICT') throw new Unsaved({ id: operationId, status: 'conflict', current: error.current, message: error.message });
        // Not saved either: it can go again when there is a plan.
        if (error.code === 'SUBSCRIPTION_READ_ONLY') throw new Unsaved({ id: operationId, ...refused(error) });
        return refused(error);
      },
    );
    if (!(await saveOperation(tx, { id: operationId, organizationId, userId, deviceId, type, hash, result }))) throw new Unsaved({ id: operationId, ...reused });
    return { id: operationId, ...result };
  }).catch((error) => {
    if (error instanceof Unsaved) return error.result;
    throw error;
  });
}

/** Whether everything that this operation needs is already on the server. */
async function isReady(person: AuthContext, needs: string[], results: Map<string, Result>, db: Database): Promise<boolean> {
  const elsewhere = needs.filter((need) => !results.has(need));
  if (needs.some((need) => results.has(need) && results.get(need)!.status !== 'applied')) return false;
  if (elsewhere.length === 0) return true;
  return withOrganization(db, person.organizationId, async (tx) => {
    for (const need of elsewhere) if ((await findOperation(tx, need))?.result.status !== 'applied') return false;
    return true;
  });
}

/** Applies what a phone captured without a signal, in order. One refusal does not stop the ones that do not depend on it. */
export async function push(person: AuthContext, input: unknown, db: Database = database()): Promise<{ results: Result[] }> {
  const { schema_version } = readFields(z.looseObject({ schema_version: z.int() }), input, 'No pudimos leer la solicitud.');
  if (schema_version < oldest) throw new AppError('APP_OUTDATED', 'Actualiza la app para subir tus registros. No se pierde ninguno.');
  const { device_id, user_id, organization_id, operations: asked } = readFields(envelope, input, 'No pudimos leer la solicitud.');
  if (user_id !== person.userId || organization_id !== person.organizationId) throw new AppError('FORBIDDEN', 'Estos registros son de otra cuenta. Entra con ella para subirlos.');
  // This server is older than the app, for a moment: a refusal saved now would be wrong later.
  if (schema_version > schemaVersion) return { results: asked.map((one) => ({ id: one.id, status: 'retry' })) };
  const results = new Map<string, Result>();
  for (const one of asked) {
    const read = operation.safeParse(one);
    let result: Result;
    // Not saved: a newer server may understand it.
    if (!read.success || !Object.hasOwn(operations, read.data.type)) result = { id: one.id, ...refused(new AppError('VALIDATION_FAILED', 'No pudimos leer esta captura. Actualiza la app.')) };
    else {
      try {
        result = (await isReady(person, read.data.depends_on, results, db)) ? await run(asOf(person, read.data.created_at, new Date()), device_id, read.data, db) : { id: one.id, status: 'blocked' };
      } catch (error) {
        if (!(error instanceof AppError)) reportError(error);
        result = { id: one.id, status: 'retry' };
      }
    }
    results.set(one.id, result);
    if (result.status === 'applied' || result.status === 'rejected') log('info', 'sync_operation', { outcome: result.status });
  }
  return { results: [...results.values()] };
}
