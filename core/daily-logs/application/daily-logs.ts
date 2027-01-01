import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, reaches } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { changedByPhone, countPresent, deleteEntry, findLog, insertEntry, insertLog, lastChanges, namesOf, updateEntry, updateLog, type EntryFields, type SavedLog } from '@/db/daily-logs';
import { linkPhoto, type PhotoDetails } from '@/db/files';
import { findProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { incidentTypes, isSameEntry, isSamePerson, logTypes, maxEntries, maxPhotos, results, weathers } from '../domain/daily-log';
import { checkCategory } from './photos';

const invalid = 'Revisa la bitácora.';
const taken = () => new AppError('IDEMPOTENCY_CONFLICT', 'Esta captura ya se guardó con otros datos.');
const closed = (log: SavedLog) => new AppError('DAILY_LOG_CLOSED', 'Esta bitácora ya se cerró. Agrega lo que falta como nota aclaratoria.', undefined, log);
const uuid = z.uuid().toLowerCase();
const keys = <Key extends string>(options: Record<Key, string>) => Object.keys(options) as [Key, ...Key[]];
const version = z.int().positive().nullable().default(null);
const description = text(2000).min(3, 'Escribe al menos 3 letras.');

const entry = z.discriminatedUnion('kind', [
  z.strictObject({ id: uuid, version, kind: z.literal('activity'), description, payload: z.strictObject({
    progress: optional(decimal(4, 'Escribe el avance, de 0 a 100 %.').refine((part) => Number(part) <= 1, 'El avance máximo es 100 %.')).default(null),
    location: optional(text(200)).default(null), result: z.enum(keys(results), 'Elige el resultado.').default('advanced'),
  }) }),
  z.strictObject({ id: uuid, version, kind: z.literal('material'), description, payload: z.strictObject({
    quantity: decimal(4, 'Escribe la cantidad.').refine((amount) => Number(amount) > 0, 'Escribe una cantidad mayor a cero.'),
    unit: text(30).min(1, 'Escribe la unidad.'), material_id: optional(uuid).default(null),
  }) }),
  z.strictObject({ id: uuid, version, kind: z.literal('incident'), description, payload: z.strictObject({
    type: z.enum(keys(incidentTypes), 'Elige el tipo de incidente.'), resolved: z.boolean().default(false), resolution: optional(text(2000)).default(null),
  }) }),
  z.strictObject({ id: uuid, version, kind: z.literal('decision'), description, payload: z.strictObject({}).default({}) }),
  // The name comes from the worker, not from who captures.
  z.strictObject({ id: uuid, version, kind: z.literal('person'), description: z.string().optional(), payload: z.strictObject({ employee_id: uuid }) }),
]);
const isUnique = (all: { id: string }[]) => new Set(all.map(({ id }) => id)).size === all.length;
const changes = z.strictObject({
  /** The version of the general data that the person saw, or nothing if it is new for them. */
  version,
  /** Nothing leaves the weather and the people as they are. In a new log, the people come from the list of the day. */
  weather: z.enum(keys(weathers), 'Elige el clima.').nullable().default(null),
  workers_present: z.int().nonnegative().max(10_000).nullable().default(null),
  entries: z.array(entry).max(maxEntries, `Máximo ${maxEntries} registros.`).refine(isUnique, 'Hay un registro repetido.').default([]),
  removed: z.array(z.strictObject({ id: uuid, version: z.int().positive() })).max(maxEntries).refine(isUnique).default([]),
});
const captured = changes.extend({
  id: uuid, project_id: z.uuid('Elige una obra.').toLowerCase(), type: z.enum(keys(logTypes), 'Elige el tipo de bitácora.').default('daily'),
  log_date: z.iso.date('Elige la fecha.').refine((day) => day >= '2000-01-01', 'Revisa la fecha.'),
});
type Changes = z.infer<typeof changes>;

/** The entries as they are saved, with the workers and materials that really exist here. */
async function complete(tx: Transaction, entries: Changes['entries']): Promise<(EntryFields & { version: number | null })[]> {
  const workers = await namesOf(tx, 'employees', entries.flatMap((one) => (one.kind === 'person' ? one.payload.employee_id : [])));
  const materials = await namesOf(tx, 'materials', entries.flatMap((one) => (one.kind === 'material' ? (one.payload.material_id ?? []) : [])));
  return entries.map((one) => {
    if (one.kind === 'person' ? !workers.has(one.payload.employee_id) : one.kind === 'material' && one.payload.material_id && !materials.has(one.payload.material_id)) throw new AppError('VALIDATION_FAILED', invalid, { [one.id]: one.kind === 'person' ? 'No encontramos a este trabajador.' : 'No encontramos este material.' });
    return { ...one, description: one.kind === 'person' ? workers.get(one.payload.employee_id)! : one.description };
  });
}

const textOf = ({ kind, description: words, payload }: EntryFields) => JSON.stringify([kind, words, payload]);

/**
 * Adds to a log what this person captured. Entries of others stay. Only the same data changed by two
 * people is a conflict, and then nothing is saved: the capture waits in its phone until someone chooses.
 */
async function apply(tx: Transaction, { organizationId, userId }: AuthContext, log: SavedLog, asked: Changes, { isNew = false, deviceId }: { isNew?: boolean; deviceId?: string } = {}): Promise<SavedLog> {
  const saved = new Map(log.entries.map((one) => [one.id, one]));
  const entries = await complete(tx, asked.entries);
  const changed = entries.filter((one) => saved.has(one.id) && !isSameEntry(one, saved.get(one.id)!));
  const removed = asked.removed.filter(({ id }) => saved.has(id));
  const kept = log.entries.filter(({ id }) => !removed.some((one) => one.id === id));
  const added = entries.filter((one) => !saved.has(one.id) && ![...kept, ...entries.slice(0, entries.indexOf(one))].some((other) => isSamePerson(one, other)));
  const weather = asked.weather ?? log.weather;
  const present = asked.workers_present ?? log.workers_present;
  const isGeneral = weather !== log.weather || present !== log.workers_present;
  if (!isNew && !isGeneral && added.length + changed.length + removed.length === 0) return log;
  if (log.status === 'closed') throw closed(log);
  const general = asked.version === log.version ? [] : [...(weather !== log.weather ? ['weather'] : []), ...(present !== log.workers_present ? ['workers_present'] : [])];
  const stale = [...general, ...[...changed, ...removed].filter((one) => saved.get(one.id)!.version !== one.version).map(({ id }) => `entry ${id}`)];
  // The queue of a phone goes in order, so it may send two captures in a row without knowing the versions of the first.
  if (stale.length > 0 && !(deviceId && (await changedByPhone(tx, log.id, stale, { userId, deviceId })))) throw new AppError('VERSION_CONFLICT', 'Alguien más cambió esta bitácora. Elige qué datos se quedan.', undefined, { ...log, authors: await lastChanges(tx, log.id, stale) });
  if (changed.some((one) => one.kind !== saved.get(one.id)!.kind)) throw taken();
  if (kept.length + added.length > maxEntries) throw new AppError('VALIDATION_FAILED', invalid, { entries: `Máximo ${maxEntries} registros.` });

  if (isGeneral) await updateLog(tx, log.id, { weather, workers_present: present });
  for (const one of added) if (!(await insertEntry(tx, { organizationId, userId }, log.id, one))) throw taken();
  for (const one of changed) await updateEntry(tx, one);
  for (const { id } of removed) await deleteEntry(tx, id);
  const count = [[added.length, 'agregó'], [changed.length, 'cambió'], [removed.length, 'quitó']].filter(([many]) => many).map(([many, did]) => `${did} ${many}`);
  await recordChange(tx, {
    organizationId, userId, projectId: log.project_id, action: 'daily_log.create', entityType: 'daily_log', entityId: log.id,
    summary: `${isNew ? 'Abrió' : 'Actualizó'} la bitácora del ${formatDay(log.log_date)}${count.length > 0 ? `. Registros: ${count.join(', ')}` : ''}.`,
    before: isNew ? undefined : { weather: log.weather, workers_present: log.workers_present, ...Object.fromEntries([...changed, ...removed].map(({ id }) => [`entry ${id}`, textOf(saved.get(id)!)])) },
    after: { weather, workers_present: present, ...Object.fromEntries([...added, ...changed].map((one) => [`entry ${one.id}`, textOf(one)])) },
  });
  return (await findLog(tx, { id: log.id }))!;
}

/** Saves a capture. The second daily log of the same project and day joins the first one. `isSeen` is false when it had something that this person had not seen. */
export async function saveLog(person: AuthContext, input: unknown, db: Database = database(), deviceId?: string): Promise<{ record: SavedLog; created: boolean; isSeen: boolean }> {
  authorize(person, 'daily_log.create');
  const { id, project_id, type, log_date, ...asked } = readFields(captured, input, invalid);
  authorizeProject(person, 'daily_log.create', project_id);
  return withOrganization(db, person.organizationId, async (tx) => {
    // Two first captures of the same day wait for each other here.
    const project = await findProject(tx, project_id, true);
    const before = (await findLog(tx, { id }, true)) ?? (type === 'daily' ? await findLog(tx, { projectId: project_id, date: log_date }, true) : undefined);
    if (before) {
      if (before.project_id !== project_id || before.log_date !== log_date || before.type !== type) throw taken();
      return { record: await apply(tx, person, before, asked, { deviceId }), created: false, isSeen: asked.version === before.version };
    }
    const { today, stopped } = await companyDays(tx, person.organizationId, project.status_changed_at);
    if (log_date > today) throw new AppError('VALIDATION_FAILED', invalid, { log_date: 'La fecha no puede ser futura.' });
    if (project.status !== 'active' && (!stopped || log_date > stopped)) throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. Solo acepta bitácoras hasta el día en que se detuvo.');
    if (!asked.weather) throw new AppError('VALIDATION_FAILED', invalid, { weather: 'Elige el clima.' });
    const fields = { project_id, type, log_date, weather: asked.weather, workers_present: asked.workers_present ?? (await countPresent(tx, project_id, log_date)) };
    if (!(await insertLog(tx, person, id, fields))) throw taken();
    return { record: await apply(tx, person, (await findLog(tx, { id }))!, { ...asked, version: 1 }, { isNew: true }), created: true, isSeen: true };
  });
}

export async function findVisible(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<SavedLog> {
  const log = z.uuid().safeParse(id).success ? await findLog(tx, { id }) : undefined;
  if (!log || !reaches(person, 'daily_log.read', { projectId: log.project_id, createdBy: log.created_by })) throw new AppError('NOT_FOUND', 'No encontramos esta bitácora.');
  if (!lock) return log;
  // First the project, like a new capture, so that the two never wait for each other.
  await findProject(tx, log.project_id, true);
  return (await findLog(tx, { id }, true))!;
}

export async function editLog(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<SavedLog> {
  authorize(person, 'daily_log.create');
  const asked = readFields(changes, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => apply(tx, person, await findVisible(tx, person, id, true), asked));
}

export async function getLog(person: AuthContext, id: string, db: Database = database()): Promise<SavedLog> {
  authorize(person, 'daily_log.read');
  return withOrganization(db, person.organizationId, (tx) => findVisible(tx, person, id));
}

/** The ones that this person can see among these, for the phone. */
export async function readLogs(tx: Transaction, person: AuthContext, ids: string[]): Promise<SavedLog[]> {
  const logs: SavedLog[] = [];
  for (const id of ids) {
    const log = await findLog(tx, { id });
    if (log && reaches(person, 'daily_log.read', { projectId: log.project_id, createdBy: log.created_by })) logs.push(log);
  }
  return logs;
}

/** Adds a photo that is being uploaded. Whoever can fill the log can add one, until it is closed. */
export async function addPhoto(tx: Transaction, person: AuthContext, fileId: string, logId: string, details: PhotoDetails = {}): Promise<void> {
  authorize(person, 'daily_log.create');
  const { organizationId, userId } = person;
  const log = await findVisible(tx, person, logId, true);
  const before = log.photos.find(({ id }) => id === fileId);
  if (!before && log.status === 'closed') throw closed(log);
  // One that failed leaves its place to others until it is sent again.
  if ((!before || before.status === 'failed') && log.photos.filter(({ status }) => status !== 'failed').length >= maxPhotos) throw new AppError('VALIDATION_FAILED', `Esta bitácora ya tiene ${maxPhotos} fotos.`);
  if (!before) await checkCategory(tx, log.project_id, details);
  // It arrived before, and only the answer was lost.
  if (!(await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'daily_log', id: logId }, details))) return;
  await recordChange(tx, { organizationId, userId, projectId: log.project_id, action: 'daily_log.create', entityType: 'daily_log', entityId: log.id, summary: `Agregó una foto a la bitácora del ${formatDay(log.log_date)}.` });
}
