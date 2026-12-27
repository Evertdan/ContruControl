import sharp from 'sharp';
import { findFile, saveThumbnail } from '@/db/files';
import type { Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { fileServices } from './files';

const side = 320;

/** A small copy for the lists. Doing it again writes the same file in the same place. */
export async function makeThumbnail({ organizationId, fileId }: Tasks['file.thumbnail'], save: (work: (tx: Transaction) => Promise<void>) => Promise<void>, _signal?: AbortSignal, { db, storage } = fileServices()) {
  const file = await withOrganization(db, organizationId, (tx) => findFile(tx, fileId));
  const bytes = file && (await storage.read(file.storageKey, file.size));
  if (!bytes) throw new Error('The file of the thumbnail is not there');
  const small = await sharp(bytes).resize(side, side, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  const key = `thumbnails/${organizationId}/${fileId}`;
  await storage.write(key, new Uint8Array(small), 'image/webp');
  await save((tx) => saveThumbnail(tx, fileId, key));
}
