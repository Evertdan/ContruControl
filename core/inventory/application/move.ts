import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { chargedTo, givenBack, valueOf } from '@/core/shared/material-value';
import { measure } from '@/core/shared/measure';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { categories } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { lastCostOf, materials, type Material } from '@/db/materials';
import type { Place } from '@/db/places';
import { findProject, type SavedProject } from '@/db/projects';
import { findRecord, findRecords } from '@/db/records';
import { chargesOf, chargeMovement, changeMaterial, costsOf, differenceOf, findMovement, giveBackGone, insertMovement, type NewMovement } from '@/db/stock';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { decimal, optional, readFields, text } from '@/lib/server/fields';
import { reachPlace } from './places';
import { stockOf } from './stock';

const invalid = 'Revisa el movimiento.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const place = z.uuid('Elige una bodega u obra.').toLowerCase();
const quantity = decimal(4, 'Escribe una cantidad.').refine((value) => value !== '0', 'Escribe una cantidad mayor a cero.');
const common = { id: uuid, material_id: z.uuid('Elige un material.').toLowerCase() };
const when = { occurred_on: z.iso.date('Elige la fecha.').refine((day) => day >= '2000-01-01', 'Revisa la fecha.').optional() };
const line = uuid.nullable().default(null);
const movement = z.discriminatedUnion('type', [
  z.strictObject({ ...common, ...when, type: z.literal('transfer'), from_location_id: place, to_location_id: place, quantity, carried_by: text(200).min(1, 'Escribe quién lo lleva.'), budget_category_id: line, from_budget_category_id: line }),
  z.strictObject({ ...common, ...when, type: z.literal('consumption'), location_id: place, quantity, notes: optional(text(500)).default(null), budget_category_id: line }),
  // It is counted now: an old count would undo what moved since.
  z.strictObject({ ...common, type: z.literal('adjustment'), location_id: place, counted_quantity: decimal(4, 'Escribe cuánto contaste.'), reason: text(500).min(3, 'Escribe el motivo, de al menos 3 letras.') }),
], 'Elige qué vas a registrar.');
type Asked = z.infer<typeof movement>;

/** The day only matters if the person said it: today is another one tomorrow. */
function isSame(before: NonNullable<Awaited<ReturnType<typeof findMovement>>>, asked: Asked, userId: string): boolean {
  if (before.created_by !== userId || before.type !== asked.type || before.material_id !== asked.material_id) return false;
  if (asked.type === 'adjustment') return before.counted_quantity === asked.counted_quantity && before.reason === asked.reason && (before.from_location_id ?? before.to_location_id) === asked.location_id;
  if ((asked.occurred_on && before.occurred_on !== asked.occurred_on) || before.quantity !== asked.quantity || before.budget_category_id !== asked.budget_category_id) return false;
  return asked.type === 'transfer' ? before.from_location_id === asked.from_location_id && before.to_location_id === asked.to_location_id && before.reason === asked.carried_by && before.from_budget_category_id === asked.from_budget_category_id : before.from_location_id === asked.location_id && before.reason === asked.notes;
}

/** What is saved of each kind. An adjustment is the difference with what the movements say. */
async function detail(tx: Transaction, asked: Asked, day: string): Promise<NewMovement> {
  const { id, type, material_id } = asked;
  const one = { id, material_id, occurred_on: day, counted_quantity: null, from_budget_category_id: null };
  if (type === 'transfer') return { ...one, type, from_location_id: asked.from_location_id, to_location_id: asked.to_location_id, quantity: asked.quantity, reason: asked.carried_by, budget_category_id: asked.budget_category_id, from_budget_category_id: asked.from_budget_category_id };
  if (type === 'consumption') return { ...one, type, from_location_id: asked.location_id, to_location_id: null, quantity: asked.quantity, reason: asked.notes, budget_category_id: asked.budget_category_id };
  const difference = await differenceOf(tx, material_id, asked.location_id, asked.counted_quantity);
  if (!difference) throw wrong('counted_quantity', 'Es lo mismo que dice el sistema.');
  const [from_location_id, to_location_id] = difference.is_more ? [null, asked.location_id] : [asked.location_id, null];
  return { ...one, type, from_location_id, to_location_id, quantity: difference.quantity, reason: asked.reason, budget_category_id: null, counted_quantity: asked.counted_quantity };
}

const summaryOf = (asked: Asked, { quantity: count }: NewMovement, { name, unit }: Material, from: Place, to?: Place) => {
  if (to) return `Trasladó ${measure(count, unit)} de ${name}, de ${from.name} a ${to.name}.`;
  return asked.type === 'consumption' ? `Usó ${measure(count, unit)} de ${name} en ${from.name}.` : `Ajustó ${name} en ${from.name}: contó ${measure((asked as { counted_quantity: string }).counted_quantity, unit)}.`;
};

/**
 * Moves, uses or counts material. It is saved even if the stock ends below zero: the material already moved, and
 * the manager is told. A project pays for what comes to it from outside, once: using it there costs nothing more.
 * An exempt project also pays its VAT, and gets back what it was charged when the material leaves. None gets back what it was never charged.
 */
export async function moveMaterial(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.move');
  const asked = readFields(movement, input, invalid);
  const action = asked.type === 'adjustment' ? 'inventory.adjust' : 'inventory.move';
  authorize(person, action);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const answer = async (created: boolean) => ({ record: { id: asked.id, stock: await stockOf(tx, person, asked.material_id) }, created });
    const replayed = async () => {
      const before = await findMovement(tx, asked.id);
      if (before && !isSame(before, asked, userId)) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese movimiento ya se guardó con otros datos.');
      return before !== undefined;
    };
    if (await replayed()) return answer(false);
    const from = await reachPlace(tx, person, action, asked.type === 'transfer' ? asked.from_location_id : asked.location_id);
    const to = asked.type === 'transfer' ? await reachPlace(tx, person, action, asked.to_location_id) : undefined;
    if (to?.id === from.id) throw wrong('to_location_id', 'Elige un lugar distinto.');
    if (asked.type === 'consumption' && !from.project_id) throw wrong('location_id', 'Este material está en una bodega. Trasládalo primero a la obra.');
    // The projects and then the material: the same order as when it is received.
    const projects = new Map<string, SavedProject>();
    for (const id of [from.project_id, to?.project_id].filter((one) => typeof one === 'string').sort()) projects.set(id, await findProject(tx, id, true));
    const material = (await findRecord(tx, materials, asked.material_id, true)) as Material;
    if (await replayed()) return answer(false);
    const target = to?.project_id ? projects.get(to.project_id) : undefined;
    const { today, stopped } = await companyDays(tx, organizationId, target?.status_changed_at ?? null);
    const day = ('occurred_on' in asked && asked.occurred_on) || today;
    if (day > today) throw wrong('occurred_on', 'La fecha no puede ser futura.');
    if (target && target.status !== 'active' && (!stopped || day > stopped)) throw new AppError('INVALID_TRANSITION', 'Esa obra está detenida. Solo recibe material hasta el día en que se detuvo.');
    const category = 'budget_category_id' in asked ? asked.budget_category_id : null;
    const charged = to?.project_id ?? from.project_id;
    if (category && (await findRecords(tx, categories, [category]))[0]?.project_id !== (charged ?? null)) throw wrong('budget_category_id', 'Elige una partida de esta obra.');
    // Older phones do not say it: it is taken from none.
    const origin = asked.type === 'transfer' ? asked.from_budget_category_id : null;
    if (origin && (!from.project_id || (await findRecords(tx, categories, [origin]))[0]?.project_id !== from.project_id)) throw wrong('from_budget_category_id', 'Elige una partida de la obra de donde sale.');
    const saved = await detail(tx, asked, day);
    const { subtotal, total } = await lastCostOf(tx, material.id);
    const last = { subtotal, total: total ?? subtotal };
    const giver = from.project_id ? projects.get(from.project_id) : undefined;
    const isBack = to && giver?.tax_kind === 'exempt';
    const { back, ...value } = to && giver ? givenBack(await chargesOf(tx, material.id, from.id, giver.id), saved.quantity, last, giver.tax_kind, await costsOf(tx, material.id, from.id, giver.id)) : { ...valueOf(last, saved.quantity), back: 0n };
    if (!(await insertMovement(tx, person, saved, material.last_cost_cents, to && (isBack || total !== null) ? value : undefined))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese movimiento ya se guardó con otros datos.');
    if (to) {
      if (giver) await chargeMovement(tx, person, asked.id, { project_id: giver.id, budget_category_id: origin ?? (to.project_id ? null : category), cents: -back, day });
      if (target) await chargeMovement(tx, person, asked.id, { project_id: target.id, budget_category_id: category, cents: chargedTo(target.tax_kind, value), day });
      if (target) await giveBackGone(tx, person, [asked.id]);
    }
    const log = (projectId: string | null, summary: string) => recordChange(tx, { organizationId, userId, projectId: projectId ?? undefined, action, entityType: 'stock_movement', entityId: asked.id, summary });
    // Each project has its own line, because who reads one may not see the other.
    if (from.project_id && to?.project_id) {
      await log(from.project_id, summaryOf(asked, saved, material, from, { ...to, name: 'otra obra' }));
      await log(to.project_id, summaryOf(asked, saved, material, { ...from, name: 'otra obra' }, to));
    } else await log(charged, summaryOf(asked, saved, material, from, to));
    await changeMaterial(tx, organizationId, material.id);
    return answer(true);
  });
}

/** From a phone without a signal. A count is not one of them: what it compares with may be old. */
export async function moveCaptured(person: AuthContext, payload: Record<string, unknown>, db: Database) {
  if (payload.type === 'adjustment') throw wrong('type', 'Un ajuste necesita conexión.');
  return { id: (await moveMaterial(person, payload, db)).record.id };
}
