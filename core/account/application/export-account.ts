import { strToU8, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { exported, filesAfter, findLastExport, lockExports, readTable, type ExportedTable } from '@/db/account';
import { recordChange } from '@/db/activity';
import { addTask, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { writeCsv } from '@/lib/server/spreadsheet';
import { missingFromCopy } from '../domain/copy-content';

const input = z.strictObject({ id: z.uuid('No pudimos identificar esta copia.').toLowerCase() });
const perDay = 3;
/** Each part is made in memory. */
const partBytes = 50 * 1024 * 1024;
/** In the place without versions, so a copy with everything can really be deleted. */
const placeOf = (organizationId: string, id: string) => `uploads/${organizationId}/exports/${id}`;

const guide = `Copia de los datos de tu empresa en ContruControl.

Cada archivo CSV es una lista y se abre con Excel. Los importes están en pesos.
Las columnas que terminan en _id dicen con qué registro de otra lista se relaciona cada renglón.
Tus fotos y documentos vienen aparte, en los archivos ZIP numerados: su nombre empieza con el id de la lista «Archivos», y «Archivos por registro» dice a qué pertenece cada uno.
${missingFromCopy.length > 0 ? `
No incluye los PDF que hace la app: ${missingFromCopy.join(', ')}. Descárgalos desde cada pantalla.
` : ''}`;

export type AccountCopy = { name: string; url: string }[];
/** Asks for a copy of everything, and with the same id, whether it is ready: then it answers where each part is. */
export async function exportAccount(person: AuthContext, request: unknown, { db, storage } = fileServices()): Promise<AccountCopy | undefined> {
  authorize(person, 'organization.export');
  const { id } = readFields(input, request, 'No pudimos preparar la copia.');
  const { organizationId, userId } = person;
  const start = (tx: Transaction) => addTask(tx, 'account.export', { organizationId, exportId: id, part: 0, after: null });
  const checkLimit = (recent: number) => { if (recent >= perDay) throw new AppError('RATE_LIMITED', `Pediste ${perDay} copias en un día. Mañana puedes pedir otra.`); };
  const asked = await withOrganization(db, organizationId, async (tx) => {
    const { asked, recent } = await lockExports(tx, organizationId, id);
    if (asked) return asked;
    checkLimit(recent);
    await recordChange(tx, { organizationId, userId, action: 'organization.export', entityType: 'organization', entityId: id, summary: 'Pidió una copia de todos los datos de la empresa.' });
    await start(tx);
    return undefined;
  });
  if (!asked) return undefined;
  // Read after its task: one that ends in between is ready.
  const parts = await partsOf(storage, organizationId, id);
  if (parts || asked.isWaiting) return parts;
  if (!asked.canRestart) throw new AppError('NOT_FOUND', 'Esta copia ya no está disponible. Pide una nueva.');
  // Doing a part twice writes the same place.
  await withOrganization(db, organizationId, async (tx) => {
    const { asked: now, recent } = await lockExports(tx, organizationId, id);
    if (!now?.canRestart) return; // somebody else started it
    checkLimit(recent);
    await start(tx);
  });
  return undefined;
}

type Files = ReturnType<typeof fileServices>['storage'];
/** Where each part is, or nothing until the last one is done. The links only work for some minutes. */
async function partsOf(storage: Files, organizationId: string, id: string): Promise<AccountCopy | undefined> {
  const place = placeOf(organizationId, id);
  const index = await storage.read(`${place}/index`, 1_000);
  if (!index) return undefined;
  const { parts } = JSON.parse(new TextDecoder().decode(index)) as { parts: number };
  return Promise.all(Array.from({ length: parts }, async (_, part) => {
    const name = part === 0 ? 'Datos.zip' : `Archivos ${part}.zip`;
    return { name, url: await storage.downloadLink(`${place}/${part}`, 'application/zip', name) };
  }));
}

export type LastCopy = { id: string; requested_at: string; status: 'pending' | 'ready' | 'failed' | 'expired'; parts: AccountCopy };
/** The latest copy and how many can still be asked for today. It starts nothing. */
export async function lastCopy(person: AuthContext, { db, storage } = fileServices()): Promise<{ copy: LastCopy | null; left_today: number }> {
  authorize(person, 'organization.export');
  const { organizationId } = person;
  const { last, recent } = await withOrganization(db, organizationId, findLastExport);
  const left_today = Math.max(0, perDay - recent);
  if (!last) return { copy: null, left_today };
  // Read after the tasks: one that ends in between is ready, not failed.
  const parts = await partsOf(storage, organizationId, last.id);
  const status = parts ? 'ready' : last.state === 'failed' ? 'failed' : last.state === null || last.state === 'completed' || last.state === 'cancelled' ? 'expired' : 'pending';
  return { copy: { id: last.id, requested_at: last.requested_at, status, parts: parts ?? [] }, left_today };
}

const safe = (name: string) => name.replace(/[/\\:*?"<>|\p{Cc}]/gu, '_');
type Save = (work: (tx: Transaction) => Promise<void>) => Promise<void>;
/** Makes one part and leaves the next one asked for, so a big company never depends on one long task. Doing it again writes the same place. */
export async function makeAccountPart({ organizationId, exportId, part, after }: Tasks['account.export'], save: Save, { db, storage } = fileServices(), maxBytes = partBytes): Promise<void> {
  const place = placeOf(organizationId, exportId);
  const content: Zippable = {};
  let last: string | null = null;
  if (part === 0) {
    content['LÉEME.txt'] = strToU8(guide);
    await withOrganization(db, organizationId, async (tx) => {
      for (const name of Object.keys(exported) as ExportedTable[]) content[`${exported[name]}.csv`] = writeCsv([await readTable(tx, organizationId, name)]);
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' }); // all the lists at the same moment
  } else {
    const files = await withOrganization(db, organizationId, (tx) => filesAfter(tx, after, maxBytes));
    if (files.length === 0) {
      await storage.write(`${place}/index`, new TextEncoder().encode(JSON.stringify({ parts: part })), 'application/json');
      return save(async () => {});
    }
    const missing: string[] = [];
    for (const { id, key, name, size } of files) {
      const bytes = await storage.read(key, size);
      if (bytes) content[`${id} ${safe(name)}`] = [bytes, { level: 0 }]; // photos and PDFs are already small
      else missing.push(`${id} ${name}`);
    }
    // It says what it could not find instead of giving an incomplete copy as complete.
    if (missing.length > 0) content['No encontrados.txt'] = strToU8(missing.join('\n'));
    last = files.at(-1)!.id;
  }
  await storage.write(`${place}/${part}`, zipSync(content) as Uint8Array<ArrayBuffer>, 'application/zip');
  await save(async (tx) => void (await addTask(tx, 'account.export', { organizationId, exportId, part: part + 1, after: last })));
}
