import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { newEquipment } from '@/db/equipment';
import { supersededMoves } from '@/db/equipment-events';
import { eventTypes, historyOfEquipment, spentThisMonth } from '@/db/equipment-history';
import { findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const filters = z.object({ type: z.enum(eventTypes).optional() });

/** Its work, fuel, failures, services and places in one list. Only who sees costs knows what each thing cost. */
export async function getHistory(person: AuthContext, equipmentId: string, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'equipment.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const { type } = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  const seesCosts = Boolean(permissions['equipment.read_costs'][person.role]);
  return withOrganization(db, person.organizationId, async (tx) => {
    // An archived one keeps its history.
    const one = await findRecord(tx, newEquipment, equipmentId);
    if (projectIds && !(one.project_id && projectIds.includes(one.project_id))) throw new AppError('NOT_FOUND', newEquipment.messages.missing);
    const { data, next_cursor } = toPage(await historyOfEquipment(tx, one.id, page, { type, projectIds }), page, ({ place }) => place);
    const superseded = data.some((line) => line.type === 'assignment') ? await supersededMoves(tx, one.id) : undefined;
    const lines = data.map(({ place: _, cost_cents, expense, ...line }) => ({ ...line, ...(superseded?.has(line.id) && { is_superseded: true }), ...(seesCosts && { cost_cents, expense }) }));
    return { data: lines, next_cursor, ...(seesCosts && { spent_this_month_cents: await spentThisMonth(tx, one.id, person.organizationId) }) };
  });
}
