import { sql } from 'drizzle-orm';
import type { Database } from './client';

export type OwnProfile = { name: string; phone: string | null; email: string | null; has_photo: boolean; has_signature: boolean };

/** This table has no row security: every query needs the person. */
export async function findOwnProfile(db: Database, userId: string): Promise<OwnProfile | undefined> {
  const { rows } = await db.execute<OwnProfile>(sql`
    select s.name, s.phone, u.email, s.photo_jpeg is not null as has_photo, s.signature_png is not null as has_signature
    from user_settings s left join auth_users u on u.id = s.user_id where s.user_id = ${userId}`);
  return rows[0];
}

export async function saveOwnProfile(db: Database, userId: string, { name, phone }: { name: string; phone: string }): Promise<void> {
  await db.execute(sql`update user_settings set name = ${name}, phone = ${phone}, updated_at = now() where user_id = ${userId}`);
}

export async function findPhoto(db: Database, userId: string): Promise<Buffer | undefined> {
  const { rows } = await db.execute<{ photo: Buffer | null }>(sql`select photo_jpeg as photo from user_settings where user_id = ${userId}`);
  return rows[0]?.photo ?? undefined;
}

export async function savePhoto(db: Database, userId: string, photo: Uint8Array | null): Promise<void> {
  await db.execute(sql`update user_settings set photo_jpeg = ${photo && Buffer.from(photo)}, updated_at = now() where user_id = ${userId}`);
}

export async function findOwnSignature(db: Database, userId: string): Promise<Buffer | undefined> {
  const { rows } = await db.execute<{ signature: Buffer | null }>(sql`select signature_png as signature from user_settings where user_id = ${userId}`);
  return rows[0]?.signature ?? undefined;
}

export async function saveOwnSignature(db: Database, userId: string, signature: Uint8Array | null): Promise<void> {
  await db.execute(sql`update user_settings set signature_png = ${signature && Buffer.from(signature)}, updated_at = now() where user_id = ${userId}`);
}
