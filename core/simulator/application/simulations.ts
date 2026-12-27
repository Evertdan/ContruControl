import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { marginBp } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { createRecord, editRecord, findRecord, type Lines } from '@/db/records';
import { deleteSimulation, listSimulations, maxCompared, replaceSimulationItems, simulationItems, simulations, type SavedItem, type SavedSimulation, type SimulationItem } from '@/db/simulations';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, requiredText, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { compare } from '../domain/compare';
import { lineTotal, simulate } from '../domain/simulate';

const invalid = 'Revisa los datos de la simulación.';
/** Of a line and of a whole simulation. */
const most = 100_000_000_00;
const item = z.strictObject({
  description: requiredText(200), unit: z.string('Escribe la unidad.').trim().min(1, 'Escribe la unidad.').max(20, 'Máximo 20 caracteres.'),
  quantity: decimal(4, 'Escribe una cantidad de hasta 4 decimales.').refine((value) => value !== '0', 'Escribe una cantidad.').refine((value) => Number(value) <= 1_000_000_000, 'Revisa la cantidad: es demasiado grande.'),
  unit_cost_cents: z.int('Escribe el costo.').min(0, 'Escribe un costo de cero o más.').max(most, 'Revisa el costo: es demasiado grande.'),
});
const fields = {
  name: requiredText(200), description: optional(text(500)).default(null), price_cents: z.int('Escribe el precio.').min(1, 'Escribe el precio.').max(most, 'Revisa el precio: es demasiado grande.'),
  target_margin: decimal(6, 'Escribe el margen que buscas.').refine((value) => Number(value) < 1, 'El margen debe ser menor a 100 %.'),
  items: z.array(item, 'Agrega al menos un costo.').min(1, 'Agrega al menos un costo.').max(200, 'Máximo 200 costos.'),
};
const captured = z.strictObject({ id: z.uuid().toLowerCase(), ...fields });
const changes = z.strictObject({ version: z.int().positive(), ...fields });

const asText = (items: SimulationItem[]) => JSON.stringify(items.map(({ description, unit, quantity, unit_cost_cents }) => [description, unit, quantity, unit_cost_cents]));
const detailOf = async <One extends { id: string }>(tx: Transaction, one: One) => {
  const { price_cents, target_margin, ...rest } = one as One & SavedSimulation;
  const items = await simulationItems(tx, one.id);
  return { ...rest, price_cents, target_margin, items, result: simulate(items, price_cents, target_margin) };
};
/** The costs as they are saved, and what they add up to. */
function measure(items: SimulationItem[], price: number, target: string) {
  const { cost_cents, suggested_price_cents } = simulate(items, price, target);
  if (cost_cents > most || suggested_price_cents > Number.MAX_SAFE_INTEGER) throw new AppError('VALIDATION_FAILED', invalid, { items: 'Revisa los costos: suman demasiado.' });
  return { cost_cents, lines: items.map((one): SavedItem => ({ ...one, total_cents: Number(lineTotal(one)) })) };
}
const linesOf = (tx: Transaction, person: AuthContext, id: string, items: SavedItem[]): Lines => ({
  value: asText(items), read: async () => asText(await simulationItems(tx, id)), attach: (one) => detailOf(tx, one), save: () => replaceSimulationItems(tx, person, id, items),
});

const withMargin = <One extends SavedSimulation>(one: One) => ({ ...one, margin_bp: Number(marginBp(BigInt(one.price_cents), BigInt(one.cost_cents))) });

/** Only the company sees its simulations: they show what it earns. */
export async function createSimulation(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'simulator.write');
  const { id, items, ...asked } = readFields(captured, input, invalid);
  const { cost_cents, lines } = measure(items, asked.price_cents, asked.target_margin);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { record, created } = await createRecord(tx, simulations, person, id, { ...asked, cost_cents }, `Guardó la simulación ${asked.name}.`, linesOf(tx, person, id, lines));
    return { record: await detailOf(tx, record), created };
  });
}

export async function getSimulation(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'simulator.use');
  return withOrganization(db, person.organizationId, async (tx) => detailOf(tx, await findRecord(tx, simulations, id)));
}

export async function getSimulations(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  authorize(person, 'simulator.use');
  const page = readPage(query);
  const { q } = readFields(z.object({ q: text(100).default('') }), Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  const { data, next_cursor } = toPage(await withOrganization(db, person.organizationId, (tx) => listSimulations(tx, page, { q })), page, ({ name }) => name);
  return { data: data.map(withMargin), next_cursor };
}

/** Two or more, side by side: `ids` has them separated by commas. */
export async function compareSimulations(person: AuthContext, ids: string | null, db: Database = database()) {
  authorize(person, 'simulator.use');
  const chosen = z.array(z.uuid().toLowerCase()).min(2).max(maxCompared).safeParse([...new Set(ids?.toLowerCase().split(','))]);
  if (!chosen.success) throw new AppError('VALIDATION_FAILED', `Elige de 2 a ${maxCompared} simulaciones para compararlas.`);
  const data = (await withOrganization(db, person.organizationId, (tx) => listSimulations(tx, { limit: maxCompared }, { q: '', ids: chosen.data }))).map(withMargin);
  if (data.length !== chosen.data.length) throw new AppError('NOT_FOUND', 'Una de las simulaciones ya no existe. Vuelve a elegirlas.');
  return { data, winner: compare(data) };
}

export async function editSimulation(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'simulator.write');
  const { version, items, ...asked } = readFields(changes, input, invalid);
  const { cost_cents, lines } = measure(items, asked.price_cents, asked.target_margin);
  return withOrganization(db, person.organizationId, async (tx) =>
    detailOf(tx, await editRecord(tx, simulations, person, id, version, { ...asked, cost_cents }, `Editó la simulación ${asked.name}.`, linesOf(tx, person, id, lines))));
}

/** It is deleted for good: nothing depends on it. The quote that came out of it stays. */
export async function removeSimulation(person: AuthContext, id: string, query: URLSearchParams, db: Database = database()): Promise<void> {
  authorize(person, 'simulator.write');
  const { version } = readFields(z.object({ version: z.coerce.number().int().positive() }), Object.fromEntries(query), invalid);
  await withOrganization(db, person.organizationId, async (tx) => {
    const one = await findRecord(tx, simulations, id, true);
    if (one.version !== version) throw new AppError('VERSION_CONFLICT', simulations.messages.changed, undefined, await detailOf(tx, one));
    await deleteSimulation(tx, one.id);
    await recordChange(tx, { organizationId: person.organizationId, userId: person.userId, action: 'simulator.write', entityType: 'simulation', entityId: one.id, operation: 'delete', summary: `Eliminó la simulación ${one.name}.` });
  });
}
