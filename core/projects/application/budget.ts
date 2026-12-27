import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { mul } from '@/core/shared/money';
import { authorizeProject, permissions } from '@/core/shared/permissions';
import { budgetItems, categories, listCategories, listItems, type BudgetLine, type Category, type CategoryFields, type Item, type ItemFields } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { findProject } from '@/db/projects';
import { createRecord, editRecord, findRecord, type Kind } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const maxCategories = 200;
const maxCents = 100_000_000_000_00;
const id = z.uuid().toLowerCase();
const version = z.coerce.number().int().positive();
const amount = (what: string) => z.int(`Escribe ${what}.`).nonnegative(`Escribe ${what} de cero o más.`).max(maxCents, 'Revisa el importe: es demasiado grande.');
const category = { name: requiredText(100) };
export const itemFields = {
  budget_category_id: z.uuid('Elige una partida.').toLowerCase(),
  name: requiredText(200),
  unit: text(20).min(1, 'Escribe la unidad.'),
  quantity: decimal(4, 'Escribe una cantidad de hasta 4 decimales.').refine((value) => value !== '0', 'Escribe una cantidad mayor a cero.'),
  unit_cost_cents: amount('el costo'),
  unit_price_cents: amount('el precio'),
};
type TypedItem = z.infer<z.ZodObject<typeof itemFields>>;
const invalidCategory = 'Revisa los datos de la partida.';
const invalidItem = 'Revisa los datos del concepto.';

/** A resident sees what has to be built, not what it costs or what it is sold for. */
const seesMoney = ({ role }: AuthContext) => permissions['project.read_costs'][role] !== undefined;
const shownItem = (person: AuthContext, { project_id: _, ...item }: Item) => (seesMoney(person) ? item : { id: item.id, version: item.version, budget_category_id: item.budget_category_id, name: item.name, unit: item.unit, quantity: item.quantity });

/** Runs a change with the project locked, so two people never add the same category at once. */
async function changing<T>(person: AuthContext, asked: string, db: Database, work: (tx: Transaction, projectId: string, author: { organizationId: string; userId: string; projectId: string }) => Promise<T>): Promise<T> {
  const projectId = asked.toLowerCase();
  authorizeProject(person, 'budget.update', projectId);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    await findProject(tx, projectId, true);
    return work(tx, projectId, { organizationId, userId, projectId });
  });
}

/** The line, only if it belongs to this project: the person may not be in the other one. */
async function lineOf<Fields extends CategoryFields>(tx: Transaction, kind: Kind<Fields>, projectId: string, lineId: string) {
  const line = await findRecord(tx, kind, lineId);
  if (line.project_id !== projectId) throw new AppError('NOT_FOUND', kind.messages.missing);
  return line;
}

const plain = (name: string) => name.normalize('NFC').toLocaleLowerCase('es-MX').replace(/\s+/g, ' ');
async function checkName(tx: Transaction, projectId: string, name: string, own: string) {
  const others = (await listCategories(tx, projectId)).filter((line) => line.id !== own);
  if (others.some((line) => plain(line.name) === plain(name))) throw new AppError('VALIDATION_FAILED', invalidCategory, { name: 'Esta obra ya tiene una partida con ese nombre.' });
  if (others.length >= maxCategories) throw new AppError('VALIDATION_FAILED', `Una obra puede tener hasta ${maxCategories} partidas.`);
}

export async function getCategories(person: AuthContext, asked: string, db: Database = database()) {
  const projectId = asked.toLowerCase();
  authorizeProject(person, 'budget.read', projectId);
  return withOrganization(db, person.organizationId, async (tx) => {
    await findProject(tx, projectId);
    const data = await listCategories(tx, projectId);
    if (!seesMoney(person)) return { data: data.map(({ adjustment_cents: _, budget_cents: __, ...line }): Partial<BudgetLine> => line) };
    return { data, budget_cents: data.reduce((sum, line) => sum + line.budget_cents, 0) };
  });
}

export async function createCategory(person: AuthContext, asked: string, input: unknown, db: Database = database()): Promise<{ record: Category; created: boolean }> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    const { id: lineId, name } = readFields(z.strictObject({ id, ...category }), input, invalidCategory);
    await checkName(tx, projectId, name, lineId);
    return createRecord(tx, categories, author, lineId, { project_id: projectId, name }, `Agregó la partida ${name}.`);
  });
}

export async function renameCategory(person: AuthContext, asked: string, lineId: string, input: unknown, db: Database = database()): Promise<Category> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    const { version: seen, name } = readFields(z.strictObject({ version, ...category }), input, invalidCategory);
    const line = await lineOf(tx, categories, projectId, lineId);
    await checkName(tx, projectId, name, line.id);
    return editRecord(tx, categories, author, line.id, seen, { project_id: projectId, name }, `Cambió el nombre de la partida ${line.name} a ${name}.`);
  });
}

export async function getItems(person: AuthContext, asked: string, query: URLSearchParams, db: Database = database()) {
  const projectId = asked.toLowerCase();
  authorizeProject(person, 'budget.read', projectId);
  const page = readPage(query);
  const { category_id } = readFields(z.object({ category_id: z.uuid().optional() }), Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => {
    await findProject(tx, projectId);
    const { data, next_cursor } = toPage(await listItems(tx, projectId, category_id, page), page, ({ place }) => place);
    return { data: data.map(({ place: _, ...item }) => shownItem(person, item)), next_cursor };
  });
}

/** The typed data with its totals, which the server always calculates. */
export function priced(projectId: string, item: TypedItem): ItemFields {
  const total = (cents: number) => mul(BigInt(cents), item.quantity);
  const [cost, price] = [total(item.unit_cost_cents), total(item.unit_price_cents)];
  if (cost > maxCents || price > maxCents) throw new AppError('VALIDATION_FAILED', invalidItem, { quantity: 'Revisa la cantidad: el importe es demasiado grande.' });
  return { project_id: projectId, ...item, total_cost_cents: Number(cost), total_price_cents: Number(price) };
}

const checkCategory = (tx: Transaction, projectId: string, categoryId: string) => lineOf(tx, categories, projectId, categoryId).catch((error) => {
  throw error instanceof AppError ? new AppError('VALIDATION_FAILED', invalidItem, { budget_category_id: 'Elige una partida de esta obra.' }) : error;
});

export async function createItem(person: AuthContext, asked: string, input: unknown, db: Database = database()): Promise<{ record: Item; created: boolean }> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    const { id: lineId, ...item } = readFields(z.strictObject({ id, ...itemFields }), input, invalidItem);
    const { name } = await checkCategory(tx, projectId, item.budget_category_id);
    return createRecord(tx, budgetItems, author, lineId, priced(projectId, item), `Agregó ${item.name} a la partida ${name}.`);
  });
}

export async function editItem(person: AuthContext, asked: string, lineId: string, input: unknown, db: Database = database()): Promise<Item> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    const { version: seen, ...item } = readFields(z.strictObject({ version, ...itemFields }), input, invalidItem);
    const line = await lineOf(tx, budgetItems, projectId, lineId);
    await checkCategory(tx, projectId, item.budget_category_id);
    return editRecord(tx, budgetItems, author, line.id, seen, priced(projectId, item), `Editó ${item.name} del presupuesto.`);
  });
}
