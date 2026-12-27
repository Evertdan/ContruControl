import { z } from 'zod';
import { parsePhone } from '@/core/shared/contact';
import { AppError } from '@/core/shared/errors';
import { findOwnProfile, findPhoto, saveOwnProfile, savePhoto, type OwnProfile } from '@/db/profile';
import { database } from '@/db/client';
import { parsed, readFields, requiredText } from '@/lib/server/fields';
import { drawImage } from '@/lib/server/image';
import type { Identity } from './get-auth-context.ts';

const fields = z.strictObject({ name: requiredText(120), phone: parsed(parsePhone, 'Escribe los 10 dígitos del teléfono.') });

/** It is of the person, not of a company: it also works without one, or when its plan ended. */
function personOf(identity: Identity | null): string {
  if (!identity) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  return identity.userId;
}
const found = (profile: OwnProfile | undefined): OwnProfile => {
  if (!profile) throw new AppError('NOT_FOUND', 'No encontramos tu perfil. Vuelve a entrar.');
  return profile;
};

export const readProfile = async (identity: Identity | null): Promise<OwnProfile> => found(await findOwnProfile(database(), personOf(identity)));

export async function editProfile(identity: Identity | null, input: unknown): Promise<OwnProfile> {
  const userId = personOf(identity);
  await saveOwnProfile(database(), userId, readFields(fields, input, 'Revisa los datos marcados.'));
  return readProfile(identity);
}

export async function readPhoto(identity: Identity | null): Promise<Uint8Array<ArrayBuffer>> {
  const photo = await findPhoto(database(), personOf(identity));
  if (!photo) throw new AppError('NOT_FOUND', 'No tienes foto.');
  return new Uint8Array(photo);
}

/** `null` takes it away. */
export async function changePhoto(identity: Identity | null, bytes: Uint8Array | null): Promise<OwnProfile> {
  const userId = personOf(identity);
  const photo = bytes && (await drawImage(bytes, ['png', 'jpeg', 'webp'], 'Elige una imagen PNG, JPG o WebP.', (image) => image.resize(256, 256).flatten({ background: '#fff' }).jpeg({ quality: 80 })));
  await savePhoto(database(), userId, photo);
  return readProfile(identity);
}
