import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { addEquipmentPhoto } from '@/core/equipment/application/equipment';
import { addEventPhoto } from '@/core/equipment/application/failures';
import { addAssetPhoto } from '@/core/inventory/application/assets';
import { addMaterialPhoto } from '@/core/inventory/application/materials';
import { addPhoto } from '@/core/daily-logs/application/daily-logs';
import { addProjectPhoto } from '@/core/daily-logs/application/photos';
import { addEstimatePhoto } from '@/core/estimates/application/estimates';
import { addReceptionFile } from '@/core/orders/application/receive-order';
import { findMovement } from '@/core/finance/application/expenses';
import { asOf, permissions, reaches, refuseReadOnly } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { countRecentFiles, findFile, findFileRecords, insertFile, isLinked, isSameFile, isUsedElsewhere, linkToMovement, updateFile } from '@/db/files';
import { addTask } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { optional, text } from '@/lib/server/fields';
import { reportError } from '@/lib/server/monitor';
import { linkSeconds, storage, type Storage } from '@/lib/server/storage';
import { detectFileType, fileTypes, hasPngText, maxImageSide, type FileType } from '../domain/file-type';

type Services = { db: Database; storage: Storage };
export const fileServices = (): Services => ({ db: database(), storage: storage() });
const missing = () => new AppError('NOT_FOUND', 'No encontramos este archivo.');
const isId = (id: string) => z.uuid().safeParse(id).success;
const uploadKeyOf = (organizationId: string, id: string) => `uploads/${organizationId}/${id}`;
/** What is left over is private and nobody can open it: failing to remove it changes no answer. */
const discard = (storage: Storage, key: string) => storage.remove(key).catch(reportError);

const newFile = z
  .strictObject({
    id: z.uuid().toLowerCase(), // as the database keeps it
    name: z.string().trim().min(1).max(200),
    type: z.enum(Object.keys(fileTypes) as [FileType]),
    size: z.int().positive(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    captured_at: z.iso.datetime({ offset: true }).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    /** The expense or income that it proves, which is already saved. */
    transaction_id: z.uuid().toLowerCase().optional(),
    /** The log that it illustrates, also already saved. */
    daily_log_id: z.uuid().toLowerCase().optional(),
    /** The project of a photo that goes straight to its gallery. */
    project_id: z.uuid().toLowerCase().optional(),
    /** The estimate whose progress it shows. */
    estimate_id: z.uuid().toLowerCase().optional(),
    /** The material that it shows. */
    material_id: z.uuid().toLowerCase().optional(),
    /** The tool that it shows. */
    asset_id: z.uuid().toLowerCase().optional(),
    /** The machine that it shows. */
    equipment_id: z.uuid().toLowerCase().optional(),
    /** The failure of a machine, or what its meter shows. */
    equipment_event_id: z.uuid().toLowerCase().optional(),
    /** The delivery of an order: a photo or its note. */
    reception_id: z.uuid().toLowerCase().optional(),
    description: optional(text(200)).optional(),
    place: optional(text(200)).optional(),
    budget_category_id: z.uuid().toLowerCase().nullish(),
  })
  .refine(({ type, size }) => size <= fileTypes[type], { path: ['size'], message: 'El archivo es demasiado grande.' })
  .refine(({ transaction_id, daily_log_id, project_id, estimate_id, material_id, asset_id, equipment_id, equipment_event_id, reception_id }) => [transaction_id, daily_log_id, project_id, estimate_id, material_id, asset_id, equipment_id, equipment_event_id, reception_id].filter(Boolean).length < 2, { path: ['project_id'], message: 'Un archivo es de un movimiento, de una bitácora, de una estimación, de un material, de una herramienta, de un equipo, de una entrega o de una obra.' })
  .refine(({ daily_log_id, project_id, description, place, budget_category_id }) => daily_log_id || project_id || !(description || place || budget_category_id), { path: ['project_id'], message: 'Solo las fotos de una obra llevan descripción, lugar o partida.' });

/** Enough for a full day of photos without signal; it stops a phone that repeats by mistake. */
const uploadsPerHour = 300;

/** A receipt is added by whoever captured the movement, or by who can edit any. */
async function addReceipt(tx: Transaction, person: AuthContext, fileId: string, movementId: string) {
  const movement = await findMovement(tx, person, movementId);
  const { organizationId, userId } = person;
  if (movement.created_by !== userId && !permissions[`${movement.type}.update`][person.role]) throw new AppError('FORBIDDEN', 'Solo quien registró este movimiento puede agregar comprobantes.');
  if (!(await linkToMovement(tx, { id: fileId, organizationId, createdBy: userId }, movement.id))) return;
  await recordChange(tx, {
    organizationId, userId, projectId: movement.project_id ?? undefined, action: `${movement.type}.update`, entityType: movement.type, entityId: movement.id,
    summary: `Agregó un comprobante a ${movement.folio}: ${movement.description}.`,
  });
}

/** Asking again with the same id gives another address, so an interrupted upload can go on. */
export async function requestUpload({ db, storage }: Services, who: AuthContext, input: unknown) {
  const parsed = newFile.safeParse(input);
  if (!parsed.success) throw new AppError('VALIDATION_FAILED', 'Revisa el archivo.', Object.fromEntries(parsed.error.issues.map(({ path, message }) => [path.join('.'), message])));
  const { id, name, type, size, sha256, captured_at: capturedAt, latitude, longitude, transaction_id: movementId, daily_log_id: logId, project_id: projectId, estimate_id: estimateId, material_id: materialId, asset_id: assetId, equipment_id: equipmentId, equipment_event_id: eventId, reception_id: receptionId, description, place, budget_category_id } = parsed.data;
  const details = { description, place, budget_category_id };
  if ((logId || projectId || estimateId || materialId || assetId || equipmentId || eventId) && !type.startsWith('image/')) throw new AppError('VALIDATION_FAILED', 'Aquí solo se admiten fotos.');
  const { organizationId, userId } = who;
  const uploadKey = uploadKeyOf(organizationId, id);
  const asked = { id, organizationId, createdBy: userId, storageKey: uploadKey, name, type, size, sha256, capturedAt, latitude, longitude };
  const file = await withOrganization(db, organizationId, async (tx) => {
    const recent = await countRecentFiles(tx, userId);
    const isNew = await insertFile(tx, asked);
    // One that was already registered can finish, whatever happened to the plan since. Adding it to a record is a new change.
    const record = movementId ?? logId ?? projectId ?? estimateId ?? materialId ?? assetId ?? equipmentId ?? eventId ?? receptionId;
    const isGoingOn = !who.isBeingErased && !isNew && (!record || (await isLinked(tx, id, record)));
    const person = isGoingOn ? { ...who, readOnlySince: undefined } : asOf(who, capturedAt, new Date());
    refuseReadOnly(person);
    if (isNew && recent >= uploadsPerHour) throw new AppError('RATE_LIMITED', 'Subiste muchos archivos en poco tiempo. Continúa en unos minutos.');
    const saved = (await isSameFile(tx, asked)) && (await findFile(tx, id));
    if (!saved) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese archivo ya existe con otro contenido.');
    // Who can see a receipt is not who can see a photo.
    const use = movementId ? { type: 'transaction' as const, id: movementId } : logId ? { type: 'daily_log' as const, id: logId } : estimateId ? { type: 'estimate' as const, id: estimateId } : materialId ? { type: 'material' as const, id: materialId } : assetId ? { type: 'asset' as const, id: assetId } : equipmentId ? { type: 'equipment' as const, id: equipmentId } : eventId ? { type: 'equipment_event' as const, id: eventId } : receptionId ? { type: 'reception' as const, id: receptionId } : projectId && { type: 'project' as const, id: projectId };
    if (use && (await isUsedElsewhere(tx, id, use))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese archivo ya es de otro registro.');
    if (movementId) await addReceipt(tx, person, id, movementId);
    if (logId) await addPhoto(tx, person, id, logId, details);
    if (estimateId) await addEstimatePhoto(tx, person, id, estimateId);
    if (materialId) await addMaterialPhoto(tx, person, id, materialId);
    if (assetId) await addAssetPhoto(tx, person, id, assetId);
    if (equipmentId) await addEquipmentPhoto(tx, person, id, equipmentId);
    if (eventId) await addEventPhoto(tx, person, id, eventId);
    if (receptionId) await addReceptionFile(tx, person, id, receptionId);
    if (projectId) await addProjectPhoto(tx, person, id, projectId, details);
    if (saved.status === 'failed') await updateFile(tx, id, { status: 'pending' });
    return saved;
  });
  if (file.status === 'ready') return { id, status: 'ready' as const };
  const url = await storage.uploadLink(uploadKey, type, size);
  return { id, status: 'pending' as const, upload: { method: 'PUT' as const, url, headers: { 'content-type': type }, expires_in: linkSeconds } };
}

async function check(bytes: Uint8Array | undefined, { type, size, sha256 }: { type: string; size: number; sha256: string }) {
  if (!bytes) return { problem: 'El archivo no se terminó de subir.' };
  if (bytes.length !== size || createHash('sha256').update(bytes).digest('hex') !== sha256) return { problem: 'El archivo llegó incompleto o distinto.' };
  if (detectFileType(bytes) !== type) return { problem: 'El contenido no corresponde al tipo de archivo.' };
  if (!type.startsWith('image/')) return {};
  const image = await sharp(bytes).metadata().catch(() => undefined);
  if (!image) return { problem: 'La imagen está dañada.' };
  const { width, height, exif, xmp, iptc } = image;
  if (Math.max(width, height) > maxImageSide) return { problem: `La imagen mide más de ${maxImageSide} píxeles.` };
  // It may say where the photo was taken; the phone removes it before the upload.
  if (exif || xmp || iptc || hasPngText(bytes)) return { problem: 'La imagen conserva datos ocultos del teléfono.' };
  // The header can be right and the rest cut off, so it reads the whole image.
  const complete = await sharp(bytes).raw().toBuffer().then(() => true, () => false);
  if (!complete) return { problem: 'La imagen está dañada.' };
  return { width, height };
}

/** Checks what was uploaded and keeps those exact bytes elsewhere: the upload address still works for minutes. */
export async function completeUpload({ db, storage }: Services, person: AuthContext, id: string) {
  if (person.isBeingErased) refuseReadOnly(person); // without a plan, what was on its way still finishes
  const { organizationId, userId } = person;
  const file = isId(id) && (await withOrganization(db, organizationId, (tx) => findFile(tx, id)));
  if (!file || file.createdBy !== userId) throw missing();
  const uploadKey = uploadKeyOf(organizationId, id);
  if (file.status === 'ready') {
    await discard(storage, uploadKey);
    return { id, status: 'ready' as const };
  }
  const bytes = await storage.read(uploadKey, file.size);
  const { problem, width, height } = await check(bytes, file);
  if (problem || !bytes) {
    const changed = await withOrganization(db, organizationId, (tx) => updateFile(tx, id, { status: 'failed' }));
    // The phone asked twice and the other request already finished it.
    if (!changed) return { id, status: 'ready' as const };
    if (bytes) await discard(storage, uploadKey);
    throw new AppError('VALIDATION_FAILED', problem ?? 'Revisa el archivo.', { file: problem ?? '' });
  }
  const storageKey = `files/${organizationId}/${id}`;
  await storage.write(storageKey, bytes, file.type);
  await withOrganization(db, organizationId, async (tx) => {
    const changed = await updateFile(tx, id, { status: 'ready', storageKey, width, height });
    if (changed && width) await addTask(tx, 'file.thumbnail', { organizationId, fileId: id });
  });
  await discard(storage, uploadKey);
  return { id, status: 'ready' as const };
}

/** A 5-minute address, for whoever can see a record that has the file, or uploaded it and has not linked it. */
export async function openFile({ db, storage }: Services, person: AuthContext, id: string, { thumbnail = false, download = false } = {}): Promise<string> {
  if (!isId(id)) throw missing();
  const file = await withOrganization(db, person.organizationId, async (tx) => {
    const found = await findFile(tx, id);
    if (found?.status !== 'ready') return undefined;
    const { linked, records } = await findFileRecords(tx, id);
    const visible = linked ? records.some((record) => reaches(person, record.action, record)) : found.createdBy === person.userId;
    return visible ? found : undefined;
  });
  if (!file) throw missing();
  // Until the task makes it, the list shows the whole image.
  if (thumbnail && file.thumbnailKey) return storage.downloadLink(file.thumbnailKey, 'image/webp', file.name);
  return storage.downloadLink(file.storageKey, file.type, file.name, download);
}
