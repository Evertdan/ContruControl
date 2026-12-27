import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/concepts/import/route';
import type { Role } from '@/core/shared/permissions';
import { applyMigrations } from '@/db/apply-migrations';
import { createDatabase } from '@/db/client';
import { currentIdentity } from '@/lib/server/session';
import { createCompany, signIn } from './fixtures';

vi.mock('@/lib/server/session', () => ({ currentIdentity: vi.fn(async () => null) }));

const url = process.env.INTEGRATION_DATABASE_URL!;
const db = createDatabase(url);
let company: Awaited<ReturnType<typeof createCompany>>;
beforeAll(async () => {
  await applyMigrations(process.env.INTEGRATION_DATABASE_ADMIN_URL!);
  vi.stubEnv('DATABASE_URL', url);
});
beforeEach(async () => {
  company = await createCompany(db);
  await as('admin');
});
afterAll(() => db.$client.end());

const as = async (role: Role) => void vi.mocked(currentIdentity).mockResolvedValue(await signIn(company, role));
const upload = async (body: string | Uint8Array, query = '') => {
  const answer = await POST(new Request(`https://app.test/api/concepts/import${query}`, { method: 'POST', body: body as BodyInit }));
  return { status: answer.status, body: await answer.json() };
};
const saved = async () => (await company.run((tx) => tx.execute(sql`select name, category, unit, cost_cents::int as cost from concepts order by name`))).rows;
const problem = async (body: string | Uint8Array) => { const { status, body: { error } } = await upload(body); return [status, error.message]; };

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packages = 'http://schemas.openxmlformats.org/package/2006';
const lineAt = (y: number, cell: string) => `<row r="${y}"><c r="${cell}"><v>1</v></c></row>`;
/** The smallest file that Excel opens. A missing row leaves its number free, as Excel does. */
function excel(rows: (string | number | null)[][], extra: Record<string, Uint8Array> = {}, last = '') {
  const cell = (value: string | number | null, place: string) => (value === null ? '' : typeof value === 'number' ? `<c r="${place}"><v>${value}</v></c>` : `<c r="${place}" t="inlineStr"><is><t>${value}</t></is></c>`);
  const lines = rows.map((row, y) => (row.length === 0 ? '' : `<row r="${y + 1}">${row.map((value, x) => cell(value, `${'ABCDEF'[x]}${y + 1}`)).join('')}</row>`)).join('');
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="${packages}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${main}" xmlns:r="${relations}"><sheets><sheet name="Precios" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${relations}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${main}"><sheetData>${lines}${last}</sheetData></worksheet>`),
    ...extra,
  });
}

test('checks an Excel file row by row, imports only what is right and does not repeat it', async () => {
  const file = excel([
    ['Costo', 'Concepto', 'Nota', 'UNIDAD ', 'Partida'],
    [285.5, 'Firme de concreto', 'x', 'm²', 'Cimentación'],
    [],
    [null, 'Pintura vinílica', null, 'm²', 'Acabados'],
    ['$1,150.505', 'Losa maciza', null, 'm²', 'Estructura'],
    [10, 'FIRME  de concreto', null, 'm²', 'Cimentación'],
    ['gratis', 'Limpieza', null, 'm²', 'Acabados'],
    [-5, 'Descuento', null, 'pza', 'Acabados'],
    [5, 'Clavo', null, 'pza', null],
    [5, 'Clavo', null, null, 'Muros'],
    [5, null, null, 'pza', 'Muros'],
    [5, 'Tubo', null, 'una unidad de medida larguísima', 'Muros'],
  ]);
  const problems = [
    { row: 4, name: 'Pintura vinílica', cost: '', problem: 'Sin costo' },
    { row: 6, name: 'FIRME  de concreto', cost: '10', problem: 'Repetido en el archivo' },
    { row: 7, name: 'Limpieza', cost: 'gratis', problem: 'Costo no válido' },
    { row: 8, name: 'Descuento', cost: '-5', problem: 'Costo no válido' },
    { row: 9, name: 'Clavo', cost: '5', problem: 'Sin partida' },
    { row: 10, name: 'Clavo', cost: '5', problem: 'Sin unidad' },
    { row: 11, name: '', cost: '5', problem: 'Sin concepto' },
    { row: 12, name: 'Tubo', cost: '5', problem: 'Máximo 20 caracteres.' },
  ];
  expect(await upload(file, '?dry_run=true')).toEqual({ status: 200, body: { rows: 10, valid: 2, imported: 0, problems } });
  expect(await saved()).toEqual([]);
  expect((await upload(file)).body).toEqual({ rows: 10, valid: 2, imported: 2, problems });
  expect(await saved()).toEqual([{ name: 'Firme de concreto', category: 'Cimentación', unit: 'm²', cost: 28550 }, { name: 'Losa maciza', category: 'Estructura', unit: 'm²', cost: 115051 }]);
  const again = (await upload(file)).body;
  expect([again.imported, again.problems[0]]).toEqual([0, { row: 2, name: 'Firme de concreto', cost: '285.5', problem: 'Ya existe' }]);
  const { rows } = await company.run((tx) => tx.execute(sql`select summary from audit_log order by summary`));
  expect(rows).toEqual([{ summary: 'Importó Firme de concreto al catálogo.' }, { summary: 'Importó Losa maciza al catálogo.' }]);
});

test('reads the example file and a CSV as Excel saves it in Windows', async () => {
  expect((await upload(await readFile('public/plantillas/conceptos.csv'))).body).toEqual({ rows: 3, valid: 3, imported: 3, problems: [] });
  const windows = Uint8Array.from('Concepto;Partida;Unidad;Costo\r\nCañería;Instalación;m²;20\r\n', (char) => char.charCodeAt(0));
  expect((await upload(windows)).body.imported).toBe(1);
  expect(await saved()).toContainEqual({ name: 'Cañería', category: 'Instalación', unit: 'm²', cost: 2000 });
});

test('the same accented name written in two ways is one concept, and an unknown mode saves nothing', async () => {
  const file = `concepto,partida,unidad,costo\n${'Cañería'.normalize('NFC')},Muros,m²,10\n${'Cañería'.normalize('NFD')},Muros,m²,10`;
  expect((await upload(file, '?dry_run=1')).status).toBe(422);
  expect(await saved()).toEqual([]);
  expect((await upload(file)).body).toMatchObject({ imported: 1, problems: [{ row: 3, problem: 'Repetido en el archivo' }] });
});

test('two people importing the same list at once leave each concept once', async () => {
  const file = 'concepto,partida,unidad,costo\nMuro,Muros,m²,10\nCastillo,Muros,ml,20';
  const answers = await Promise.all([upload(file), upload(file)]);
  expect(answers.map(({ body }) => body.imported).sort()).toEqual([0, 2]);
  expect(await saved()).toHaveLength(2);
});

test('says what to do with a file that it cannot read', async () => {
  const head = 'concepto,partida,unidad,costo\n';
  expect(await problem('')).toEqual([422, 'Elige un archivo de Excel o CSV.']);
  expect(await problem('concepto,precio\nMuro,10')).toEqual([422, 'La primera fila debe tener las columnas concepto, partida, unidad y costo. Falta: partida, unidad, costo.']);
  expect(await problem(head)).toEqual([422, 'El archivo no tiene conceptos.']);
  expect(await problem(head + 'Muro,Muros,m²,10\n'.repeat(1001))).toEqual([422, 'El archivo tiene 1001 conceptos. Sube hasta 1000 a la vez.']);
  expect(await problem(new Uint8Array(5 * 1024 * 1024 + 1).fill(65))).toEqual([422, 'El archivo pasa de 5 MB.']);
  expect(await problem(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toEqual([422, 'Ese archivo no es una lista. Guárdalo como .xlsx o CSV.']);
  const damaged = 'No pudimos abrir el archivo. Guárdalo como .xlsx o CSV e intenta de nuevo.';
  expect(await problem(new Uint8Array([0x50, 0x4b, 3, 4, 9]))).toEqual([422, damaged]);
  expect(await problem(zipSync({ 'foto.txt': strToU8('hola') }))).toEqual([422, damaged]);
  const tooMuch = 'La lista debe caber en 5000 filas y 50 columnas. Quita lo demás del archivo.';
  // One of these cells alone would take all the memory of the server.
  for (const cell of [lineAt(1048576, 'A1048576'), lineAt(2, 'XFD2'), lineAt(2, '&#65;1048576'), lineAt(2, 'A2').replaceAll('"', "'").replace("r='2'", "r = '1048576'")]) expect(await problem(excel([['concepto']], {}, cell))).toEqual([422, tooMuch]);
  expect(await problem(head + '\n'.repeat(6000))).toEqual([422, tooMuch]);
  expect(await problem(`${head}Muro,Muros,m²,10\n"Castillo,Muros,ml,20\nLosa,Muros,m²,30`)).toEqual([422, 'Revisa las comillas de la fila 3: falta cerrar una.']);
  // 30 MB of zeros that travel as a few kilobytes.
  expect(await problem(excel([['concepto']], { 'xl/media/x.bin': new Uint8Array(30 * 1024 * 1024) }))).toEqual([422, 'El archivo tiene demasiado contenido. Deja solo la lista de conceptos.']);
});

test('only who edits the catalogue imports', async () => {
  for (const role of ['accountant', 'resident'] as const) {
    await as(role);
    expect([role, (await upload('x')).status]).toEqual([role, 403]);
  }
  vi.mocked(currentIdentity).mockResolvedValue(null);
  expect((await upload('x')).status).toBe(401);
});
