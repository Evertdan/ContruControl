import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { authorize } from '@/core/shared/permissions';
import { findLog, findPrintedProject, type SavedLog } from '@/db/daily-logs';
import { findFile } from '@/db/files';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readLogo } from '@/lib/server/pdf';
import { findVisible } from './daily-logs';
import { drawLog, layout, type PrintedLog } from './draw-log';

/** Only what the paper shows, so nothing else draws it again. A photo that is still arriving will. */
async function printed(tx: Transaction, log: SavedLog): Promise<PrintedLog> {
  const { type, log_date, weather, workers_present, status, folio, closed_at, closer } = log;
  return {
    type, log_date, weather, workers_present, status, folio, closed_at, closer, ...(await findPrintedProject(tx, log.project_id)),
    entries: log.entries.map(({ kind, description, payload }) => ({ kind, description, payload })), notes: log.notes.map(({ body, author, created_at }) => ({ body, author, created_at })),
    photos: log.photos.filter((one) => one.status === 'ready' && one.type.startsWith('image/')).map(({ id }) => id),
  };
}
const keyOf = (organizationId: string, logId: string, log: PrintedLog) => `daily-logs/${organizationId}/${logId}/${createHash('sha256').update(JSON.stringify([layout, log])).digest('hex')}`;

/** The address of the PDF, or nothing while the server draws it. */
export async function getLogPdf(person: AuthContext, id: string, { db, storage } = fileServices()): Promise<string | undefined> {
  authorize(person, 'daily_log.read');
  const { organizationId } = person;
  const logId = id.toLowerCase();
  const log = await withOrganization(db, organizationId, async (tx) => printed(tx, await findVisible(tx, person, logId)));
  const key = keyOf(organizationId, logId, log);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `${log.folio ?? 'Bitácora'} ${log.project_name} ${log.log_date}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'daily_log.pdf', { organizationId, logId }, key));
  return undefined;
}

/** Draws the log as it is now. Doing it again writes the same file in the same place. */
export async function makeLogPdf({ organizationId, logId }: Tasks['daily_log.pdf'], { db, storage } = fileServices()): Promise<void> {
  const found = await withOrganization(db, organizationId, async (tx) => {
    const saved = await findLog(tx, { id: logId });
    if (!saved) return undefined;
    const log = await printed(tx, saved);
    const files = [];
    for (const photo of log.photos) files.push((await findFile(tx, photo))!);
    return { log, files };
  });
  if (!found) return;
  const photos: Buffer[] = [];
  for (const { storageKey, size } of found.files) {
    const bytes = await storage.read(storageKey, size);
    if (!bytes) throw new Error('The file of a photo is not there');
    photos.push(await sharp(bytes).resize(1000, 700, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 78 }).toBuffer());
  }
  await storage.write(keyOf(organizationId, logId, found.log), await drawLog(found.log, photos, await readLogo(found.log.company, storage)), 'application/pdf');
}
