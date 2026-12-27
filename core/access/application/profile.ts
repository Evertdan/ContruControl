import sharp from 'sharp';
import { z } from 'zod';
import { parsePhone } from '@/core/shared/contact';
import { AppError } from '@/core/shared/errors';
import { findOwnProfile, findOwnSignature, findPhoto, saveOwnProfile, saveOwnSignature, savePhoto, type OwnProfile } from '@/db/profile';
import { database } from '@/db/client';
import { parsed, readFields, requiredText } from '@/lib/server/fields';
import { drawImage } from '@/lib/server/image';
import { wrongFile } from '@/lib/server/read-upload';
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

export async function readSignature(identity: Identity | null): Promise<Uint8Array<ArrayBuffer>> {
  const signature = await findOwnSignature(database(), personOf(identity));
  if (!signature) throw new AppError('NOT_FOUND', 'No tienes una firma guardada.');
  return new Uint8Array(signature);
}

/** What was signed before keeps its own copy. `null` takes the saved one away. */
export async function changeSignature(identity: Identity | null, bytes: Uint8Array | null): Promise<OwnProfile> {
  const userId = personOf(identity);
  let signature: Uint8Array | null = null;
  if (bytes) {
    signature = await drawImage(bytes, ['png'], 'Dibuja tu firma otra vez.', (image) => image.resize(800, 400, { fit: 'inside', withoutEnlargement: true }).png());
    // Without a stroke every point is the same.
    const { channels } = await sharp(signature).stats();
    if (channels.every(({ min, max }) => min === max)) throw wrongFile('Dibuja tu firma antes de guardarla.');
  }
  await saveOwnSignature(database(), userId, signature);
  return readProfile(identity);
}
