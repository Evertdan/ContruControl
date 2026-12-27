import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { centsOf } from '@/core/shared/money';
import { authorizeProject } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { budgetNames, listCategories } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { addBudget, type BudgetItem } from '@/db/projects';
import { readRows, same } from '@/lib/server/import-rows';
import { categoryName, changing, maxCategories, priced, typedItem } from './budget.ts';

const columns = ['partida', 'concepto', 'unidad', 'cantidad', 'costo', 'precio'] as const;
type Cells = Record<(typeof columns)[number], string>;
type Problem = { row: number; name: string; problem: string };

function readRow(cells: Cells): BudgetItem | string {
  for (const column of columns) if (!cells[column]) return `Sin ${column}`;
  const [unit_cost_cents, unit_price_cents] = [centsOf(cells.costo), centsOf(cells.precio)];
  if (unit_cost_cents === undefined) return 'Costo no válido';
  if (unit_price_cents === undefined) return 'Precio no válido';
  const category = categoryName.safeParse(cells.partida);
  const quantity = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cells.cantidad) ? cells.cantidad.replaceAll(',', '') : cells.cantidad;
  const item = typedItem.safeParse({ name: cells.concepto, unit: cells.unidad, quantity, unit_cost_cents, unit_price_cents });
  const error = category.error ?? item.error;
  if (error) return error.issues[0]!.message;
  try {
    return { category: category.data!, ...priced(item.data!) };
  } catch (wrong) {
    if (wrong instanceof AppError) return 'Importe demasiado grande';
    throw wrong;
  }
}

/** Adds the rows that are right, with the categories that the project does not have yet, and says what is wrong with the rest. */
export async function importBudget(person: AuthContext, asked: string, file: Uint8Array, dryRun: boolean, db: Database = database()) {
  authorizeProject(person, 'budget.update', asked.toLowerCase());
  const rows = await readRows(file, columns); // before the lock: a big file takes a while
  return changing(person, asked, db, async (tx, projectId, author) => {
    const saved = await listCategories(tx, projectId);
    const names = new Map(saved.map(({ name }) => [same(name), name]));
    const known = names.size;
    const placeOf = (category: string, name: string) => JSON.stringify([same(category), same(name)]);
    const nameOf = new Map(saved.map(({ id, name }) => [id, name]));
    const taken = new Set((await budgetNames(tx, projectId)).map((item) => placeOf(nameOf.get(item.category_id)!, item.name)));
    const inFile = new Set<string>();
    const problems: Problem[] = [];
    const ready: BudgetItem[] = [];
    for (const { row, cells } of rows) {
      const read = readRow(cells);
      const place = placeOf(cells.partida, cells.concepto);
      const full = !names.has(same(cells.partida)) && names.size >= maxCategories;
      const problem = typeof read === 'string' ? read : taken.has(place) ? 'Ya existe' : inFile.has(place) ? 'Repetido en el archivo' : full ? `Una obra puede tener hasta ${maxCategories} partidas` : undefined;
      if (problem) { problems.push({ row, name: cells.concepto, problem }); continue; }
      const item = read as BudgetItem;
      inFile.add(place);
      // Written in another way, it is still the same category.
      if (!names.has(same(item.category))) names.set(same(item.category), item.category);
      ready.push({ ...item, category: names.get(same(item.category))! });
    }
    const imported = dryRun ? 0 : ready.length;
    if (imported > 0) {
      await addBudget(tx, author, ready, new Map(saved.map(({ id, name }) => [name, id])));
      await recordChange(tx, { ...author, action: 'budget.update', entityType: 'project', entityId: projectId, summary: `Importó ${imported} ${imported === 1 ? 'concepto' : 'conceptos'} al presupuesto.` });
    }
    return { rows: rows.length, valid: ready.length, imported, new_categories: [...names.values()].slice(known), cost_cents: ready.reduce((sum, item) => sum + item.total_cost_cents, 0), problems };
  });
}
