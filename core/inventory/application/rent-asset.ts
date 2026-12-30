import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { splitTaxIncluded } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { addRental, addRentalAccount, dayOfReturn, endRental, extraOf, findRental, lastReturn, openRental } from '@/db/assets';
import { database, type Database } from '@/db/client';
import { findOrganization } from '@/db/organizations';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { destination, detailOf, reachAsset } from './assets';
import { changeAsset, checkVersion, isReplayed } from './move-asset';

const invalid = 'Revisa los datos de la renta.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const version = z.int().positive();
const day = (message: string) => z.iso.date(message).refine((value) => value >= '2000-01-01', 'Revisa la fecha.');
const cents = (message: string) => z.int(message).positive('Escribe un monto mayor a cero.').max(100_000_000_00, 'Revisa el monto: es demasiado grande.');
const rental = z.strictObject({
  id: uuid, version, renter_name: text(200).min(1, 'Escribe a quién se la rentas.'), rate_period: z.enum(['day', 'week', 'month'], 'Elige cómo se cobra.'), rate_cents: cents('Escribe el precio.'),
  starts_on: day('Elige cuándo sale.'), expected_return_on: day('Elige cuándo regresa.'), due_date: day('Elige cuándo pagará.'), total_cents: cents('Escribe cuánto te pagará en total.'), has_invoice: z.boolean('Indica si lleva factura.'),
});
const comeback = z.strictObject({ id: uuid, version, to_location_id: z.uuid('Elige una bodega u obra.').toLowerCase(), returned_on: day('Elige cuándo regresó.').optional(), needs_repair: z.boolean().default(false), extra_cents: cents('Escribe cuánto le cobrarás de más, o déjalo vacío.').optional(), notes: optional(text(500)).default(null) });

/** The part of a total that is VAT, if it has an invoice. */
const taxOf = async (tx: Transaction, organizationId: string, total: number, hasInvoice: boolean) => (hasInvoice ? Number(splitTaxIncluded(BigInt(total), (await findOrganization(tx, organizationId)).tax_rate).tax) : 0);
async function charge(tx: Transaction, person: AuthContext, account: Omit<Parameters<typeof addRentalAccount>[2], 'id'>): Promise<boolean> {
  const id = crypto.randomUUID();
  if (!(await addRentalAccount(tx, person, { ...account, id }))) return false;
  await recordChange(tx, { organizationId: person.organizationId, userId: person.userId, action: 'income.create', entityType: 'receivable', entityId: id, summary: `Creó la cuenta por cobrar: ${account.description}.` });
  return true;
}

/**
 * Rents a piece to somebody else. It leaves the inventory of its place, and what they will pay is an account to
 * collect. The total is what both agreed: the screen proposes whole periods, and the person can change it.
 */
export async function rentAsset(person: AuthContext, assetId: string, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.adjust');
  const { version: seen, due_date, total_cents, has_invoice, ...asked } = readFields(rental, input, invalid);
  if (asked.expected_return_on < asked.starts_on) throw wrong('expected_return_on', 'No puede regresar antes de salir.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const tax_cents = await taxOf(tx, organizationId, total_cents, has_invoice);
    const replayed = async () => {
      const before = await findRental(tx, asked.id);
      if (!before) return false;
      const isSame = before.created_by === userId && before.asset_id === assetId.toLowerCase() && before.due_date === due_date && before.total_cents === total_cents && before.tax_cents === tax_cents
        && (['renter_name', 'rate_period', 'rate_cents', 'starts_on', 'expected_return_on'] as const).every((name) => before[name] === asked[name]);
      if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa renta ya se guardó con otros datos.');
      return true;
    };
    const { asset, from } = await reachAsset(tx, person, 'inventory.adjust', assetId, true);
    const answer = async (created: boolean) => ({ record: await detailOf(tx, person, asset.id), created });
    if (await replayed()) return answer(false);
    await checkVersion(tx, person, asset, seen);
    if (asked.starts_on > (await companyDays(tx, organizationId, null)).today) throw wrong('starts_on', 'Regístrala el día en que sale.');
    const back = await lastReturn(tx, asset.id);
    if (back && asked.starts_on < back) throw wrong('starts_on', `Regresó de otra renta el ${formatDay(back)}. Elige ese día o uno posterior.`);
    // The state is checked first: a piece that is already rented has another open rental.
    await changeAsset(tx, person, 'inventory.adjust', { asset, from, to: undefined }, { id: crypto.randomUUID(), type: 'rented', to_status: 'rented', responsible_employee_id: null, notes: `Rentada a ${asked.renter_name}` }, `Rentó ${asset.code} ${asset.name} a ${asked.renter_name}.`);
    const account = { source_id: asked.id, debtor_name: asked.renter_name, description: `Renta de ${asset.name} (${asset.code})`, due_date, total_cents, tax_cents };
    if (!(await addRental(tx, person, { ...asked, asset_id: asset.id })) || !(await charge(tx, person, account))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa renta ya se guardó con otros datos.');
    return answer(true);
  });
}

/** A rented piece comes back, ready or to be repaired. What was agreed stays as it is; a late one can charge its extra time in another account. */
export async function returnAsset(person: AuthContext, assetId: string, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.adjust');
  const asked = readFields(comeback, input, 'Revisa la devolución.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const one = { id: asked.id, type: 'returned', to_status: asked.needs_repair ? 'in_repair' : 'available', responsible_employee_id: null, notes: asked.notes } as const;
    const replayed = async () => {
      if (!(await isReplayed(tx, person, assetId, { ...one, to_location_id: asked.to_location_id }))) return false;
      if (asked.returned_on && asked.returned_on !== (await dayOfReturn(tx, asked.id))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa devolución ya se guardó con otra fecha.');
      if (asked.extra_cents !== (await extraOf(tx, asked.id))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa devolución ya se guardó con otro cobro extra.');
      return true;
    };
    if (await replayed()) return { record: await detailOf(tx, person, assetId.toLowerCase()), created: false };
    const to = await destination(tx, person, 'inventory.adjust', asked.to_location_id);
    const { asset, from } = await reachAsset(tx, person, 'inventory.adjust', assetId, true);
    if (await replayed()) return { record: await detailOf(tx, person, asset.id), created: false };
    const open = await openRental(tx, asset.id);
    if (asset.status !== 'rented' || !open) throw new AppError('INVALID_TRANSITION', 'Esta herramienta no está rentada.');
    await checkVersion(tx, person, asset, asked.version);
    const { today } = await companyDays(tx, person.organizationId, null);
    const returned_on = asked.returned_on ?? today;
    if (returned_on > today) throw wrong('returned_on', 'La fecha no puede ser futura.');
    if (returned_on < open.starts_on) throw wrong('returned_on', 'No pudo regresar antes de salir.');
    if (asked.extra_cents && returned_on <= open.expected_return_on) throw wrong('extra_cents', 'Regresó a tiempo: no lleva cobro extra.');
    await endRental(tx, open.id, returned_on);
    await changeAsset(tx, person, 'inventory.adjust', { asset, from, to }, one, `Recibió de vuelta ${asset.code} ${asset.name} en ${to.name}${asked.needs_repair ? ', para reparar' : ''}.`);
    if (asked.extra_cents) {
      const tax_cents = await taxOf(tx, person.organizationId, asked.extra_cents, open.tax_cents > 0);
      const extra = { source_id: asked.id, debtor_name: open.renter_name, description: `Cobro extra por regreso tardío de ${asset.name} (${asset.code})`, due_date: returned_on, total_cents: asked.extra_cents, tax_cents };
      if (!(await charge(tx, person, extra))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Esa devolución ya se guardó con otros datos.');
    }
    return { record: await detailOf(tx, person, asset.id), created: true };
  });
}
