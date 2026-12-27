import { createHash, randomUUID } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { insertFile, updateFile } from '@/db/files';
import { findOrganization, setLogo, type Organization } from '@/db/organizations';
import { withOrganization, type Transaction } from '@/db/tenant';
import { wrongFile } from '@/lib/server/read-upload';

/** Enough for a printed page; the original can be much larger. */
const [width, height] = [1200, 600];
const maxPixels = 40_000_000;

/**
 * Always a PNG drawn here, whatever arrived: an SVG can carry scripts and a photo can say where
 * it was taken, and neither survives.
 */
async function draw(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const image = sharp(bytes, { limitInputPixels: maxPixels });
  // The format comes from the content, not from the name or from what the browser says.
  const { format, width: wide = 0, height: high = 0 } = await sharp(bytes, { limitInputPixels: false }).metadata().catch((): Partial<Metadata> => ({}));
  if (format !== 'png' && format !== 'jpeg' && format !== 'svg') throw wrongFile('Elige una imagen PNG, JPG o SVG.');
  if (wide * high > maxPixels) throw wrongFile('La imagen es demasiado grande. Usa una de hasta 40 megapíxeles.');
  try {
    // An SVG has no size of its own, so it can grow; a small photo would look blurred.
    return new Uint8Array(await image.rotate().resize(width, height, { fit: 'inside', withoutEnlargement: format !== 'svg' }).png().toBuffer());
  } catch {
    throw wrongFile('No pudimos abrir la imagen. Prueba con otra.');
  }
}

async function current(tx: Transaction, organizationId: string, version: number): Promise<Organization> {
  const company = await findOrganization(tx, organizationId, true);
  if (company.version !== version) throw new AppError('VERSION_CONFLICT', 'Alguien cambió estos datos. Revisa los actuales.', undefined, company);
  return company;
}

/** The previous logo stays saved: the activity still points to it. */
export async function changeLogo({ organizationId, userId, role }: AuthContext, version: number, bytes: Uint8Array, { db, storage } = fileServices()): Promise<Organization> {
  authorize({ role }, 'organization.update');
  await withOrganization(db, organizationId, (tx) => current(tx, organizationId, version)); // a late change saves no image
  const image = await draw(bytes);
  const id = randomUUID();
  const storageKey = `files/${organizationId}/${id}`;
  await storage.write(storageKey, image, 'image/png');
  return withOrganization(db, organizationId, async (tx) => {
    const before = await current(tx, organizationId, version);
    await insertFile(tx, { id, organizationId, createdBy: userId, storageKey, name: 'logo.png', type: 'image/png', size: image.length, sha256: createHash('sha256').update(image).digest('hex') });
    await updateFile(tx, id, { status: 'ready' });
    return save(tx, organizationId, userId, before, id, 'Cambió el logo de la empresa.');
  });
}

export async function removeLogo({ organizationId, userId, role }: AuthContext, version: number, { db } = fileServices()): Promise<Organization> {
  authorize({ role }, 'organization.update');
  return withOrganization(db, organizationId, async (tx) => {
    const before = await current(tx, organizationId, version);
    return before.logo_file_id ? save(tx, organizationId, userId, before, null, 'Quitó el logo de la empresa.') : before;
  });
}

async function save(tx: Transaction, organizationId: string, userId: string, before: Organization, id: string | null, summary: string) {
  await setLogo(tx, organizationId, id);
  await recordChange(tx, { organizationId, userId, action: 'organization.update', entityType: 'organization', entityId: organizationId, summary, before: { logo_file_id: before.logo_file_id }, after: { logo_file_id: id } });
  return findOrganization(tx, organizationId);
}
