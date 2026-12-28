import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, type Action } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { applyEvent, assets, endRental, findAssetEvent, openRental, type Asset, type AssetEvent, type RetireReason } from '@/db/assets';
import { database, type Database } from '@/db/client';
import { employees } from '@/db/employees';
import type { Place } from '@/db/places';
import { findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { canPass, type AssetStatus } from '../domain/asset';
import { destination, detailOf, invalid, reachAsset, responsibleOf, wrong } from './assets';

const uuid = z.uuid().toLowerCase();
const version = z.int().positive();
const place = z.uuid('Elige una bodega u obra.').toLowerCase();
const notes = optional(text(500)).default(null);
const event = z.discriminatedUnion('type', [
  z.strictObject({ id: uuid, version, type: z.literal('transfer'), to_location_id: place, responsible_employee_id: uuid.nullable().default(null), in_transit: z.boolean().default(false), notes }),
  z.strictObject({ id: uuid, version, type: z.literal('repair'), notes: text(500).min(3, 'Escribe qué tiene, en al menos 3 letras.') }),
  z.strictObject({ id: uuid, version, type: z.literal('repaired'), to_location_id: place, notes }),
  z.strictObject({ id: uuid, version, type: z.literal('retire'), retire_reason: z.enum(['wear', 'breakage', 'theft', 'sale', 'other'], 'Elige el motivo.'), responsible_employee_id: uuid.nullable().default(null), notes }),
], 'Elige qué vas a registrar.');
const reasons: Record<RetireReason, string> = { wear: 'desgaste', breakage: 'rotura', theft: 'robo o extravío', sale: 'venta', other: 'otro motivo' };

/** Saves the change of a piece, if it can pass to that state. Each project reads only what happened in it. */
export async function changeAsset(tx: Transaction, person: AuthContext, action: Action, { asset, from, to }: { asset: Asset; from: Place | undefined; to: Place | undefined }, one: Omit<AssetEvent, 'asset_id' | 'from_location_id' | 'to_location_id'>, summary: string): Promise<void> {
  if (!canPass(asset.status, one.to_status)) throw new AppError('INVALID_TRANSITION', blocked[asset.status] ?? 'Esta herramienta no admite ese cambio.');
  if (!(await applyEvent(tx, person, { ...one, asset_id: asset.id, from_location_id: from?.id ?? null, to_location_id: to?.id ?? null }))) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese cambio ya se guardó con otros datos.');
  const log = (projectId: string | null | undefined, text: string) => recordChange(tx, { organizationId: person.organizationId, userId: person.userId, projectId: projectId ?? undefined, action, entityType: 'asset', entityId: asset.id, summary: text });
  if (from?.project_id && to?.project_id && from.project_id !== to.project_id) await log(from.project_id, `Sacó ${asset.code} ${asset.name} de ${from.name}.`);
  await log(to ? (to.project_id ?? from?.project_id) : from?.project_id, summary);
}
const blocked: Partial<Record<AssetStatus, string>> = {
  rented: 'Esta herramienta está rentada. Registra primero su devolución.', in_repair: 'Esta herramienta está en reparación. Registra primero que ya quedó.', in_transit: 'Esta herramienta va en camino. Registra primero su llegada.', retired: 'Esta herramienta ya se dio de baja.',
};

/** Whether this change was already saved, with the same data, by the same person. */
export async function isReplayed(tx: Transaction, person: AuthContext, assetId: string, asked: Pick<AssetEvent, 'id' | 'type' | 'notes'> & Partial<AssetEvent>): Promise<boolean> {
  const before = await findAssetEvent(tx, asked.id);
  if (!before) return false;
  const isSame = before.created_by === person.userId && before.asset_id === assetId.toLowerCase() && (Object.keys(asked) as (keyof AssetEvent)[]).every((name) => before[name] === asked[name]);
  if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', 'Ese cambio ya se guardó con otros datos.');
  return true;
}

/** The version proves that the person saw where it is now. */
export async function checkVersion(tx: Transaction, person: AuthContext, { id, version: current }: Asset, seen: number): Promise<void> {
  if (current !== seen) throw new AppError('VERSION_CONFLICT', assets.messages.changed, undefined, await detailOf(tx, person, id));
}

/** Takes a piece to another place or person, sends it to be repaired, or gets it back. */
export async function moveAsset(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'inventory.move');
  const asked = readFields(event, input, invalid);
  if (asked.type === 'retire') return retireAsset(person, id, asked, db);
  return withOrganization(db, person.organizationId, async (tx) => {
    const responsible_employee_id = asked.type === 'transfer' ? asked.responsible_employee_id : null;
    const to_status = asked.type === 'repair' ? 'in_repair' : asked.type === 'transfer' && asked.in_transit ? 'in_transit' : responsible_employee_id ? 'in_use' : 'available';
    const one = { id: asked.id, type: asked.type === 'transfer' ? 'transferred' : asked.type === 'repair' ? 'repair' : 'returned', to_status, responsible_employee_id, notes: asked.notes } as const;
    const same = { ...one, ...('to_location_id' in asked && { to_location_id: asked.to_location_id }) };
    if (await isReplayed(tx, person, id, same)) return { record: await detailOf(tx, person, id.toLowerCase()), created: false };
    const to = 'to_location_id' in asked ? await destination(tx, person, 'inventory.move', asked.to_location_id) : undefined;
    const { asset, from } = await reachAsset(tx, person, 'inventory.move', id, true);
    if (await isReplayed(tx, person, id, same)) return { record: await detailOf(tx, person, asset.id), created: false };
    await checkVersion(tx, person, asset, asked.version);
    if (asked.type === 'repaired' && asset.status !== 'in_repair') throw new AppError('INVALID_TRANSITION', 'Esta herramienta no está en reparación.');
    if (asked.type !== 'repaired' && blocked[asset.status] && asset.status !== 'in_transit') throw new AppError('INVALID_TRANSITION', blocked[asset.status]!);
    if (asked.type === 'transfer' && to_status === asset.status && to?.id === from?.id && responsible_employee_id === asset.responsible_employee_id) throw wrong('to_location_id', 'Ya está ahí. Elige otro lugar o a otra persona.');
    const responsible = responsible_employee_id === asset.responsible_employee_id ? responsible_employee_id && (await findRecord(tx, employees, responsible_employee_id)) : await responsibleOf(tx, responsible_employee_id);
    const what = `${asset.code} ${asset.name}`;
    const where = `${what} a ${to?.name}${responsible ? `, a cargo de ${responsible.name}` : ''}`;
    const summary = asked.type === 'repair' ? `Envió a reparación ${what}: ${asked.notes}` : asked.type === 'repaired' ? `Regresó de reparación ${where}.` : asked.in_transit ? `Envió ${where}.` : `Trasladó ${where}.`;
    // While it is repaired it still belongs to the place where it was.
    await changeAsset(tx, person, 'inventory.move', { asset, from, to: to ?? from }, one, summary);
    return { record: await detailOf(tx, person, asset.id), created: true };
  });
}

/** Takes a piece out of the inventory. It is not deleted: its reason and all that happened to it stay. */
async function retireAsset(person: AuthContext, id: string, asked: Extract<z.output<typeof event>, { type: 'retire' }>, db: Database) {
  authorize(person, 'inventory.adjust');
  if (asked.retire_reason === 'other' && !asked.notes) throw wrong('notes', 'Describe el motivo.');
  return withOrganization(db, person.organizationId, async (tx) => {
    const one = { id: asked.id, type: 'retired', to_status: 'retired', retire_reason: asked.retire_reason, responsible_employee_id: asked.responsible_employee_id, notes: asked.notes } as const;
    const { asset, from } = await reachAsset(tx, person, 'inventory.adjust', id, true);
    if (await isReplayed(tx, person, id, one)) return { record: await detailOf(tx, person, asset.id), created: false };
    await checkVersion(tx, person, asset, asked.version);
    // Who answers for it may no longer work here.
    if (asked.responsible_employee_id) await findRecord(tx, employees, asked.responsible_employee_id);
    await changeAsset(tx, person, 'inventory.adjust', { asset, from, to: undefined }, one, `Dio de baja ${asset.code} ${asset.name} por ${reasons[asked.retire_reason]}.`);
    // One that was rented will not come back. What they owe stays to be collected.
    const open = await openRental(tx, asset.id);
    if (open) await endRental(tx, open.id, (await companyDays(tx, person.organizationId, null)).today);
    return { record: await detailOf(tx, person, asset.id), created: true };
  });
}
