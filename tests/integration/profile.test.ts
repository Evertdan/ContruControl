import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import * as photo from '@/app/api/settings/profile/photo/route';
import * as profile from '@/app/api/settings/profile/route';
import * as signature from '@/app/api/settings/profile/signature/route';
import { applyMigrations } from '@/db/apply-migrations';
import { findMembership } from '@/db/access';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn() }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
afterAll(() => db.$client.end());

async function enter(userId: string = randomUUID()) {
  await db.execute(sql`insert into auth_users (id, name, email, email_verified, phone, terms_version, terms_accepted_at) values (${userId}, 'Luis', ${`${userId}@ejemplo.test`}, true, '7715550100', 'x', now()) on conflict do nothing`);
  await db.execute(sql`insert into user_settings (user_id, name, phone) values (${userId}, 'Luis', '7715550100') on conflict do nothing`);
  vi.mocked(currentIdentity).mockResolvedValue({ userId, organizationId: null });
  return userId;
}
beforeEach(() => enter());
const ask = async (handler: (request: Request, context: never) => Promise<Response>, body?: BodyInit) => {
  const answer = await handler(new Request('https://app.test/', { method: 'POST', body }), {} as never);
  const isImage = answer.headers.get('content-type')?.startsWith('image/');
  return { status: answer.status, body: isImage ? Buffer.from(await answer.arrayBuffer()) : await answer.json() };
};
const picture = (width = 600, height = 400) => sharp({ create: { width, height, channels: 3, background: '#c04000' } });

test('the name, the phone and the photo stay for the next session, only for their owner', async () => {
  const mine = await enter();
  expect(await ask(profile.PATCH, JSON.stringify({ name: ' Luis Hernández ', phone: '771 555 0199' }))).toMatchObject({ status: 200, body: { name: 'Luis Hernández', phone: '7715550199', email: `${mine}@ejemplo.test`, has_photo: false } });
  const sent = await picture().withExif({ IFD0: { Artist: 'Dato privado' } }).jpeg().toBuffer();
  expect(sent.includes('Dato privado')).toBe(true);
  expect(await ask(photo.PUT, new Uint8Array(sent))).toMatchObject({ status: 200, body: { has_photo: true } });

  await enter();
  expect((await ask(photo.PUT, new Uint8Array(await picture().webp().toBuffer()))).status).toBe(200);
  await enter();
  expect((await ask(profile.GET)).body).toMatchObject({ name: 'Luis', has_photo: false });
  expect((await ask(photo.GET)).status).toBe(404);

  await enter(mine);
  expect((await ask(profile.GET)).body).toMatchObject({ name: 'Luis Hernández', phone: '7715550199', has_photo: true });
  const saved = (await ask(photo.GET)).body;
  expect(await sharp(saved).metadata()).toMatchObject({ format: 'jpeg', width: 256, height: 256 });
  expect(saved.includes('Dato privado')).toBe(false);
  expect((await ask(photo.DELETE)).body).toMatchObject({ has_photo: false, name: 'Luis Hernández' });
  expect((await ask(photo.GET)).status).toBe(404);
});

test('it says what to correct, and changes nothing', async () => {
  expect(await ask(profile.PATCH, JSON.stringify({ name: ' ', phone: '123' }))).toMatchObject({ status: 422, body: { error: { fields: { name: expect.any(String), phone: expect.any(String) } } } });
  expect((await ask(profile.PATCH, JSON.stringify({ name: 'Luis', phone: '7715550100', email: 'otro@ejemplo.test' }))).status).toBe(422);
  for (const wrong of ['no es una imagen', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', '']) expect(await ask(photo.PUT, wrong)).toMatchObject({ status: 422, body: { error: { fields: { file: expect.any(String) } } } });
  expect((await ask(profile.GET)).body).toMatchObject({ name: 'Luis', phone: '7715550100', has_photo: false });
});

test('without a session nobody reads or changes a profile', async () => {
  vi.mocked(currentIdentity).mockResolvedValue(null);
  for (const handler of [profile.GET, profile.PATCH, photo.GET, photo.PUT, photo.DELETE, signature.GET, signature.PUT, signature.DELETE]) expect((await ask(handler, '{}')).status).toBe(401);
});

test('the saved signature is replaced and deleted, and an empty one is not saved', async () => {
  const sheet = sharp({ create: { width: 800, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const drawn = async (width: number) => new Uint8Array(await sheet.clone().composite([{ input: Buffer.from(`<svg width="800" height="400"><path d="M10 200h${width}" stroke="#111" stroke-width="5"/></svg>`) }]).png().toBuffer());
  for (const wrong of [new Uint8Array(await sheet.clone().png().toBuffer()), new Uint8Array(await picture().jpeg().toBuffer()), '']) expect(await ask(signature.PUT, wrong)).toMatchObject({ status: 422, body: { error: { fields: { file: expect.any(String) } } } });
  expect((await ask(profile.GET)).body).toMatchObject({ has_signature: false });

  expect(await ask(signature.PUT, await drawn(100))).toMatchObject({ status: 200, body: { has_signature: true } });
  const first = (await ask(signature.GET)).body;
  expect(await sharp(first).metadata()).toMatchObject({ format: 'png', width: 800, height: 400, hasAlpha: true });
  await ask(signature.PUT, await drawn(500));
  expect((await ask(signature.GET)).body.equals(first)).toBe(false);
  const mine = (await currentIdentity())!.userId;
  await enter();
  expect((await ask(signature.GET)).status).toBe(404);
  await enter(mine);
  expect((await ask(signature.DELETE)).body).toMatchObject({ has_signature: false });
  expect((await ask(signature.GET)).status).toBe(404);
});

test('a new name also reaches what the person captured in each company', async () => {
  const company = await createCompany(db);
  const { userId } = await signIn(company, 'manager');
  await enter(userId);
  await ask(profile.PATCH, JSON.stringify({ name: 'Luis Hernández', phone: '7715550199' }));
  await findMembership(db, company.id, userId); // the next request there
  const { rows } = await company.run((tx) => tx.execute(sql`select name from team_members where user_id = ${userId}`));
  expect(rows).toEqual([{ name: 'Luis Hernández' }]);
});
