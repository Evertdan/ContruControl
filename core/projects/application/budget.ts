import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { mul } from '@/core/shared/money';
import { authorizeProject, permissions } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { adjustCategory, budgetItems, categories, deleteLine, listCategories, listItems, type BudgetLine, type Category, type CategoryFields, type Item } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { isBelowEstimated } from '@/db/estimates';
import { findProject } from '@/db/projects';
import { createRecord, editRecord, findRecord, type Kind } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

export const maxCategories = 200;
const maxCents = 100_000_000_000_00;
const id = z.uuid().toLowerCase();
const version = z.coerce.number().int().positive();
const amount = (what: string) => z.int(`Escribe ${what}.`).nonnegative(`Escribe ${what} de cero o más.`).max(maxCents, 'Revisa el importe: es demasiado grande.');
export const categoryName = requiredText(100);
const category = { name: categoryName };
const itemFields = {
  budget_category_id: z.uuid('Elige una partida.').toLowerCase(),
  name: requiredText(200),
  unit: text(20).min(1, 'Escribe la unidad.'),
  quantity: decimal(4, 'Escribe una cantidad de hasta 4 decimales.').refine((value) => value !== '0', 'Escribe una cantidad mayor a cero.'),
  unit_cost_cents: amount('el costo'),
  unit_price_cents: amount('el precio'),
};
/** A concept as people write it, before its category is found. */
export const typedItem = z.object(itemFields).omit({ budget_category_id: true });
const invalidCategory = 'Revisa los datos de la partida.';
const invalidItem = 'Revisa los datos del concepto.';

/** A resident sees what has to be built, not what it costs or what it is sold for. */
const seesMoney = ({ role }: AuthContext) => permissions['project.read_costs'][role] !== undefined;
const shownItem = (person: AuthContext, { project_id: _, ...item }: Item) => (seesMoney(person) ? item : { id: item.id, version: item.version, budget_category_id: item.budget_category_id, name: item.name, unit: item.unit, quantity: item.quantity });

const shownCategory = (person: AuthContext, { adjustment_cents, budget_cents, ...line }: BudgetLine): Partial<BudgetLine> => (seesMoney(person) ? { ...line, adjustment_cents, budget_cents } : line);

/** The whole budget of a project, for the phone. The caller already checked the access. */
export const budgetOf = async (tx: Transaction, person: AuthContext, projectId: string) => ({
  id: projectId,
  categories: (await listCategories(tx, projectId)).map((line) => shownCategory(person, line)),
  items: (await listItems(tx, projectId, undefined, { limit: 100_000 })).map(({ place: _, ...item }) => shownItem(person, item)),
});

/** Runs a change with the project locked, so two people never add the same category at once. */
export async function changing<T>(person: AuthContext, asked: string, db: Database, work: (tx: Transaction, projectId: string, author: { organizationId: string; userId: string; projectId: string }) => Promise<T>): Promise<T> {
  const projectId = asked.toLowerCase();
  authorizeProject(person, 'budget.update', projectId);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    await findProject(tx, projectId, true);
    return work(tx, projectId, { organizationId, userId, projectId });
  });
}

const lineChange = (author: { organizationId: string; userId: string; projectId: string }, entityType: 'budget_category' | 'budget_item', entityId: string) => ({ ...author, action: 'budget.update' as const, entityType, entityId });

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
    if (!seesMoney(person)) return { data: data.map((line) => shownCategory(person, line)) };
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

const categoryChange = z.union([
  z.strictObject({ version, ...category }),
  z.strictObject({ version, budget_cents: amount('el presupuesto'), previous_budget_cents: z.int('Vuelve a abrir el presupuesto.'), reason: text(500).min(3, 'Escribe el motivo del cambio.') }),
]);
/** Changes the name, or what the category is expected to cost, which needs a reason. */
export async function editCategory(person: AuthContext, asked: string, lineId: string, input: unknown, db: Database = database()): Promise<Category> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    // Each form says what is wrong with its own fields.
    const adjusts = typeof input === 'object' && input !== null && 'budget_cents' in input;
    const change = readFields(categoryChange.options[adjusts ? 1 : 0], input, invalidCategory) as z.infer<typeof categoryChange>;
    const line = await lineOf(tx, categories, projectId, lineId);
    if ('budget_cents' in change) return adjust(tx, author, line, change);
    const { version: seen, name } = change;
    await checkName(tx, projectId, name, line.id);
    return editRecord(tx, categories, author, line.id, seen, { project_id: projectId, name }, `Cambió el nombre de la partida ${line.name} a ${name}.`);
  });
}

/** The difference with its concepts is the adjustment, so the total is the one that the person asked for. */
async function adjust(tx: Transaction, author: Parameters<typeof lineChange>[0], line: Category, { version: seen, budget_cents, previous_budget_cents, reason }: { version: number; budget_cents: number; previous_budget_cents: number; reason: string }) {
  const { budget_cents: before, adjustment_cents } = (await listCategories(tx, line.project_id)).find(({ id: other }) => other === line.id)!;
  // Its concepts change the amount without changing the version of the category.
  if (line.version !== seen || before !== previous_budget_cents) throw new AppError('VERSION_CONFLICT', categories.messages.changed, undefined, { ...line, budget_cents: before });
  if (before === budget_cents) return line;
  await adjustCategory(tx, line.id, adjustment_cents + budget_cents - before);
  await recordChange(tx, { ...lineChange(author, 'budget_category', line.id), summary: `Ajustó el presupuesto de la partida ${line.name}.`, before: { budget_cents: before }, after: { budget_cents, reason } });
  return findRecord(tx, categories, line.id);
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
export function priced<Typed extends z.infer<typeof typedItem>>(item: Typed) {
  const total = (cents: number) => mul(BigInt(cents), item.quantity);
  const [cost, price] = [total(item.unit_cost_cents), total(item.unit_price_cents)];
  if (cost > maxCents || price > maxCents) throw new AppError('VALIDATION_FAILED', invalidItem, { quantity: 'Revisa la cantidad: el importe es demasiado grande.' });
  return { ...item, total_cost_cents: Number(cost), total_price_cents: Number(price) };
}

/** A category lowered by hand cannot lose so many concepts that it would cost less than nothing. */
async function checkBudget(tx: Transaction, projectId: string) {
  const below = (await listCategories(tx, projectId)).find((line) => line.budget_cents < 0);
  if (below) throw new AppError('INVALID_TRANSITION', `El presupuesto de ${below.name} quedaría en negativo. Ajusta primero su importe.`);
}

const checkCategory = (tx: Transaction, projectId: string, categoryId: string) => lineOf(tx, categories, projectId, categoryId).catch((error) => {
  throw error instanceof AppError ? new AppError('VALIDATION_FAILED', invalidItem, { budget_category_id: 'Elige una partida de esta obra.' }) : error;
});

export async function createItem(person: AuthContext, asked: string, input: unknown, db: Database = database()): Promise<{ record: Item; created: boolean }> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    const { id: lineId, ...item } = readFields(z.strictObject({ id, ...itemFields }), input, invalidItem);
    const { name } = await checkCategory(tx, projectId, item.budget_category_id);
    return createRecord(tx, budgetItems, author, lineId, { project_id: projectId, ...priced(item) }, `Agregó ${item.name} a la partida ${name}.`);
  });
}

export async function editItem(person: AuthContext, asked: string, lineId: string, input: unknown, db: Database = database()): Promise<Item> {
  return changing(person, asked, db, async (tx, projectId, author) => {
    const { version: seen, ...item } = readFields(z.strictObject({ version, ...itemFields }), input, invalidItem);
    const line = await lineOf(tx, budgetItems, projectId, lineId);
    await checkCategory(tx, projectId, item.budget_category_id);
    const wanted = priced(item);
    // The one of an exempt project has the VAT of its materials, which its unit cost only has rounded.
    if (item.quantity === line.quantity && item.unit_cost_cents === line.unit_cost_cents) wanted.total_cost_cents = line.total_cost_cents;
    if (await isBelowEstimated(tx, line.id, wanted)) throw new AppError('VALIDATION_FAILED', invalidItem, { quantity: 'Ya se estimó más que esto. El concepto no puede valer menos.' });
    const edited = await editRecord(tx, budgetItems, author, line.id, seen, { project_id: projectId, ...wanted }, `Editó ${item.name} del presupuesto.`);
    await checkBudget(tx, projectId);
    return edited;
  });
}

/** Takes a line out of the budget. The activity keeps what it had. */
export async function removeLine(person: AuthContext, asked: string, what: 'category' | 'item', lineId: string, seen: string | null, db: Database = database()): Promise<void> {
  await changing(person, asked, db, async (tx, projectId, author) => {
    const kind = (what === 'item' ? budgetItems : categories) as Kind<CategoryFields>;
    const { version: read } = readFields(z.object({ version }), { version: seen }, 'Vuelve a abrir el presupuesto.');
    const line = await lineOf(tx, kind, projectId, lineId);
    if (line.version !== read) throw new AppError('VERSION_CONFLICT', kind.messages.changed, undefined, line);
    await deleteLine(tx, what === 'item' ? 'budget_items' : 'budget_categories', line.id);
    await checkBudget(tx, projectId);
    const summary = what === 'item' ? `Quitó ${line.name} del presupuesto.` : `Quitó la partida ${line.name}.`;
    await recordChange(tx, { ...lineChange(author, what === 'item' ? 'budget_item' : 'budget_category', line.id), summary, before: line, operation: 'delete' });
  });
}
