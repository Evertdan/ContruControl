import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { GET as openFile } from '@/app/api/files/[id]/route';
import { DELETE, PUT } from '@/app/api/settings/organization/logo/route';
import { getPublicQuote } from '@/core/quotes/application/public-quote';
import { shareQuote } from '@/core/quotes/application/share';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';
import { startStorage } from './storage';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let files: Awaited<ReturnType<typeof startStorage>>;
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  files = await startStorage();
  for (const [name, value] of Object.entries({ DATABASE_URL: url, ...files.variables })) vi.stubEnv(name, value);
});
beforeEach(async () => { company = await createCompany(db); await as('admin'); });
afterAll(async () => { files?.stop(); await db.$client.end(); });

const as = async (role: Role, where = company) => void vi.mocked(currentIdentity).mockResolvedValue(await signIn(where, role));
const address = (version: unknown) => `https://app.test/api/settings/organization/logo?version=${version}`;
const send = async (body: Uint8Array | string, version: unknown = 1) => {
  const answer = await PUT(new Request(address(version), { method: 'PUT', body: body as BodyInit }));
  return { status: answer.status, body: await answer.json() };
};
const erase = (version: number) => DELETE(new Request(address(version), { method: 'DELETE' }));
const remove = async (version: number) => (await erase(version)).json();
const open = (id: string) => openFile(new Request('https://app.test/'), { params: Promise.resolve({ id }) });
const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: { r: 28, g: 58, b: 94, alpha: 0.5 } } });
const logos = async () => (await company.run((tx) => tx.execute(sql`select id from files`))).rows.length;

test('the logo is saved as a clean PNG, shown to the client and removed', async () => {
  const photo = await picture(3000, 1000).jpeg().withExif({ IFD0: { Copyright: 'secreto' } }).toBuffer();
  const { status, body } = await send(photo);
  expect([status, body.version, body.name]).toEqual([200, 2, 'Constructora ficticia']);
  const shown = await open(body.logo_file_id);
  expect(shown.status).toBe(302);
  const saved = Buffer.from(await (await fetch(shown.headers.get('location')!)).arrayBuffer());
  const { format, width, height, exif } = await sharp(saved).metadata();
  expect({ format, width, height, exif }).toEqual({ format: 'png', width: 1200, height: 400, exif: undefined });

  const id = randomUUID();
  await company.run((tx) => tx.execute(sql`insert into quotes (id, organization_id, created_by, client_id, project_name, cost_cents, items_cents, subtotal_cents, tax_rate, tax_cents, total_cents)
    select ${id}, ${company.id}, 'user', id, 'Casa', 100, 100, 100, 0.16, 16, 116 from clients limit 1`));
  await company.run((tx) => tx.execute(sql`insert into quote_items (id, organization_id, created_by, quote_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cents, position) values (${randomUUID()}, ${company.id}, 'user', ${id}, 'Muro', 'm²', 1, 100, 100, 100, 0)`));
  const { token } = await shareQuote({ organizationId: company.id, userId: 'user', role: 'admin', projectIds: [], memberId: 'x' }, id, db);
  const { logo_url } = (await getPublicQuote(token, db)).company;
  expect(Buffer.from(await (await fetch(logo_url!)).arrayBuffer()).equals(saved)).toBe(true);

  expect(await remove(2)).toMatchObject({ logo_file_id: null, version: 3 });
  expect((await getPublicQuote(token, db)).company.logo_url).toBeNull();
  expect(await remove(3)).toMatchObject({ version: 3 }); // nothing to remove, nothing changes
  const { rows } = await company.run((tx) => tx.execute(sql`select summary from audit_log where entity_type = 'organization' order by summary`));
  expect(rows).toEqual([{ summary: 'Cambió el logo de la empresa.' }, { summary: 'Quitó el logo de la empresa.' }]);
});

test('an SVG becomes an image, without its scripts or the files that it names', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="10"><script>alert(1)</script><rect width="10" height="10" fill="#1C3A5E"/><image xlink:href="file:///etc/passwd" width="5" height="5"/></svg>';
  const { body } = await send(svg);
  const image = sharp(Buffer.from(await (await fetch((await open(body.logo_file_id)).headers.get('location')!)).arrayBuffer()));
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  expect(info).toMatchObject({ format: 'raw', width: 1200, height: 600, channels: 4 });
  expect([...data.subarray(0, 4), ...data.subarray(-4)]).toEqual([28, 58, 94, 255, 0, 0, 0, 0]);
});

test('says what to do with something that is not a logo, and saves nothing', async () => {
  const choose = 'Elige una imagen PNG, JPG o SVG.';
  const png = await picture(300, 300).png().toBuffer();
  const cases: [Uint8Array | string, string][] = [
    ['', 'Elige una imagen.'], ['hola', choose], ['<?xml version="1.0"?><factura/>', choose], [await picture(9, 9).webp().toBuffer(), choose],
    ['<svg xmlns="http://www.w3.org/2000/svg" width="9000" height="9000"/>', 'La imagen es demasiado grande. Usa una de hasta 40 megapíxeles.'],
    [new Uint8Array(2 * 1024 * 1024 + 1), 'El archivo pasa de 2 MB.'], [png.subarray(0, png.length / 2), 'No pudimos abrir la imagen. Prueba con otra.'],
  ];
  for (const [body, message] of cases) expect(await send(body)).toMatchObject({ status: 422, body: { error: { message } } });
  expect((await send(png, 'x')).status).toBe(422);
  expect(await logos()).toBe(0);
});

test('a late change gets the current data, and only an Admin of the company changes it', async () => {
  const png = await picture(30, 30).png().toBuffer();
  const { body } = await send(png);
  expect(await send(png, 1)).toMatchObject({ status: 409, body: { error: { code: 'VERSION_CONFLICT', current: { version: 2 } } } });
  expect((await erase(1)).status).toBe(409);
  expect(await logos()).toBe(1);
  for (const role of ['manager', 'resident', 'accountant'] as const) {
    await as(role);
    expect([role, (await send(png, 2)).status, (await erase(2)).status]).toEqual([role, 403, 403]);
  }
  await as('admin', await createCompany(db));
  expect((await open(body.logo_file_id)).status).toBe(404);
  // An image for the previous company does not land in the one that is open now.
  expect((await send(png, `1&organization_id=${randomUUID()}`)).status).toBe(403);
});
