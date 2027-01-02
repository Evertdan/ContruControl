import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { readLogs } from '@/core/daily-logs/application/daily-logs';
import { readFleet } from '@/core/equipment/application/equipment';
import { readExpenses, visibleExpenses } from '@/core/finance/application/expenses';
import { readOrders } from '@/core/orders/application/orders';
import { budgetOf } from '@/core/projects/application/budget';
import { shownProject } from '@/core/projects/application/projects';
import { complete } from '@/core/quotes/application/quotes';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, permissions, type Action, type EntityType } from '@/core/shared/permissions';
import { withItems } from '@/core/templates/application/templates';
import { database, type Database } from '@/db/client';
import { daysAfter, projectsOfEmployees, readCrews, readDays } from '@/db/attendance';
import { clients } from '@/db/clients';
import { concepts } from '@/db/concepts';
import { logsAfter } from '@/db/daily-logs';
import { equipmentAfter, equipmentOfProjects } from '@/db/equipment';
import { readLaborRules } from '@/db/labor';
import { companyZone, findOrganization, findWorkWeek, organizationIds } from '@/db/organizations';
import { ordersAfter } from '@/db/orders';
import { placesAfter, placesOfProjects, readPlaces } from '@/db/places';
import { products } from '@/db/products';
import { projects, type SavedProject } from '@/db/projects';
import { quotes, type Quote } from '@/db/quotes';
import { findRecords } from '@/db/records';
import { materialsOfProjects, readKnownMaterials } from '@/db/stock';
import { forgetChanges, idsAfter, listChanges, logEnd } from '@/db/sync';
import { suppliers } from '@/db/suppliers';
import { templates } from '@/db/templates';
import { withOrganization, type Transaction } from '@/db/tenant';
import { expensesAfter, expensesOfOthers } from '@/db/transactions';
import { withContext } from '@/lib/server/log';
import { reportError } from '@/lib/server/monitor';

/** The log keeps this many days. The cursors end one day before, for the changes that were being saved. */
const logDays = 90;
const day = 86_400_000;
/** The phone keeps the records of the last 60 days. */
const operationalDays = 60;
/** The most records of a kind that a project brings when it is new for the phone. */
const projectRecords = 10_000;
const none = '00000000-0000-0000-0000-000000000000';

type Row = { id: string };
/**
 * `batch` limits the records of a page that need more queries or are big. `next` finds the ids when
 * not everybody sees the same ones; with it, a record that the person cannot see is not mentioned,
 * unless it is in `moved`: it left one of their projects.
 */
type Source = { action: Action; table: string; days?: number; batch?: number; next?: (tx: Transaction, person: AuthContext, after: string, limit: number) => Promise<string[]>; read: (tx: Transaction, person: AuthContext, ids: string[]) => Promise<Row[]> };
/** The projects of this person, or nothing when they see all of them. */
const projectsOf = (person: AuthContext) => (authorize(person, 'attendance.read') === 'organization' ? undefined : person.projectIds);
/**
 * What the phone keeps, in the order in which it is first downloaded. Each record is made with the
 * fields that the role can see. A budget goes whole, with the id of its project.
 */
const sources = {
  // What the phone needs to warn that an expense will wait for someone, and that a list goes over the limits of the law.
  company: {
    action: 'project.read', table: 'organizations', next: async (_, { organizationId }, after) => (organizationId > after ? [organizationId] : []),
    read: async (tx, { organizationId }) => {
      const { name, tax_rate, auto_approve_limit_cents, manager_approve_limit_cents } = await findOrganization(tx, organizationId);
      const { monday_hours, tuesday_hours, wednesday_hours, thursday_hours, friday_hours, saturday_hours, sunday_hours } = await findWorkWeek(tx, organizationId);
      const overtime_limits = (await readLaborRules(tx)).map(({ starts_on, double_hours, triple_hours }) => ({ starts_on, double_hours, triple_hours }));
      return [{ id: organizationId, name, timezone: await companyZone(tx, organizationId), tax_rate, auto_approve_limit_cents, manager_approve_limit_cents, schedule: { monday_hours, tuesday_hours, wednesday_hours, thursday_hours, friday_hours, saturday_hours, sunday_hours }, overtime_limits }];
    },
  },
  client: { action: 'client.read', table: 'clients', read: (tx, _, ids) => findRecords(tx, clients, ids) },
  concept: { action: 'concept.read', table: 'concepts', read: (tx, _, ids) => findRecords(tx, concepts, ids) },
  quote_template: { action: 'concept.read', table: 'quote_templates', batch: 50, read: async (tx, _, ids) => inOrder(await findRecords(tx, templates, ids), (one) => withItems(tx, one)) },
  quote: { action: 'quote.read', table: 'quotes', days: operationalDays, batch: 50, read: async (tx, _, ids) => inOrder(await findRecords(tx, quotes, ids), (one) => complete(tx, one as Quote)) },
  project: { action: 'project.read', table: 'projects', read: async (tx, person, ids) => (await findRecords(tx, projects, ids)).map((one) => shownProject(person, one as unknown as SavedProject)) },
  budget: { action: 'budget.read', table: 'projects', batch: 20, read: (tx, person, ids) => inOrder(ids, (id) => budgetOf(tx, person, id)) },
  // Who is in the list of each project. It also goes whole, with the id of its project.
  crew: { action: 'attendance.read', table: 'projects', batch: 50, read: (tx, _, ids) => readCrews(tx, ids) },
  attendance: { action: 'attendance.read', table: 'attendance', next: (tx, person, after, limit) => daysAfter(tx, after, limit, operationalDays, projectsOf(person)), read: (tx, person, ids) => readDays(tx, ids, projectsOf(person)) },
  daily_log: { action: 'daily_log.read', table: 'daily_logs', batch: 50, next: (tx, person, after, limit) => logsAfter(tx, after, limit, operationalDays, projectsOf(person)), read: readLogs },
  expense: { action: 'expense.read', table: 'transactions', next: (tx, person, after, limit) => expensesAfter(tx, after, limit, operationalDays, visibleExpenses(person)), read: readExpenses },
  supplier: { action: 'supplier.read', table: 'suppliers', read: (tx, _, ids) => findRecords(tx, suppliers, ids) },
  product: { action: 'product.read', table: 'products', read: (tx, _, ids) => findRecords(tx, products, ids) },
  // Where something can be delivered: the warehouses and the projects.
  place: { action: 'inventory.read', table: 'inventory_locations', next: (tx, person, after, limit) => placesAfter(tx, after, limit, projectsOf(person)), read: (tx, person, ids) => readPlaces(tx, ids, projectsOf(person)) },
  material: { action: 'inventory.read', table: 'materials', read: (tx, person, ids) => readKnownMaterials(tx, ids, projectsOf(person)) },
  purchase_order: { action: 'order.read', table: 'purchase_orders', batch: 50, next: (tx, person, after, limit) => ordersAfter(tx, after, limit, operationalDays, projectsOf(person)), read: readOrders },
  equipment: { action: 'equipment.read', table: 'equipment', next: (tx, person, after, limit) => equipmentAfter(tx, after, limit, projectsOf(person)), read: (tx, person, ids) => readFleet(tx, person, ids, projectsOf(person)) },
} as const satisfies Record<string, Source>;
type Type = keyof typeof sources;
const types = Object.keys(sources) as Type[];
/** Which records change with each kind of the log. */
const changedBy: Partial<Record<EntityType, Type[]>> = { organization: ['company'], attendance: ['attendance'], daily_log: ['daily_log'], employee: ['crew'], expense: ['expense'], client: ['client'], concept: ['concept'], quote_template: ['quote_template'], quote: ['quote'], project: ['project', 'budget'], supplier: ['supplier'], product: ['product'], warehouse: ['place'], material: ['material'], purchase_order: ['purchase_order'], equipment: ['equipment'], budget_category: ['budget'], budget_item: ['budget'] };

/** One after another: a transaction attends one query at a time. */
async function inOrder<One, Other>(list: One[], work: (one: One) => Promise<Other>): Promise<Other[]> {
  const done: Other[] = [];
  for (const one of list) done.push(await work(one));
  return done;
}

export type SyncChange = { type: Type; id: string; operation: 'upsert'; record: object } | { type: Type; id: string; operation: 'delete' };
async function changesOf(tx: Transaction, person: AuthContext, type: Type, ids: string[], moved?: Set<string>): Promise<SyncChange[]> {
  const records = new Map((await sources[type].read(tx, person, ids)).map((record) => [record.id, record]));
  const { next }: Source = sources[type];
  return ids.filter((id) => records.has(id) || !next || moved?.has(id)).map((id) => (records.has(id) ? { type, id, operation: 'upsert', record: records.get(id)! } : { type, id, operation: 'delete' }));
}

/** `full` is the last record of a first download that has not ended. After it come the changes made since it started. */
const cursors = z.object({
  /** A phone that never downloaded a kind of record starts again, or it would miss the old ones. */
  kinds: z.literal(types.length),
  /** It goes up when a record gains something that the phone needs. 2: the status of each worker of a crew. 3: whether a day was a holiday. 4: the hours of the company and the limits of the extra ones. */
  version: z.literal(4),
  organization: z.string(), role: z.string(), at: z.number(), log: z.tuple([z.string().regex(/^\d{1,19}$/), z.string().regex(/^\d{1,18}$/)]),
  full: z.object({ type: z.enum(types), after: z.uuid() }).optional(),
});
type Cursor = z.infer<typeof cursors>;
const write = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString('base64url');

/** With another role the phone could keep what it can no longer see, so it starts again. The queue is not touched. */
function read(text: string, { role, organizationId }: AuthContext): Cursor {
  try {
    const cursor = cursors.parse(JSON.parse(Buffer.from(text, 'base64url').toString()));
    if (cursor.role === role && cursor.organization === organizationId && cursor.at > Date.now() - (logDays - 1) * day) return cursor;
  } catch {
    // Starting again also repairs a cursor that cannot be read.
  }
  throw new AppError('CURSOR_EXPIRED', 'Hay que volver a descargar tus datos.');
}

const queries = z.object({ limit: z.coerce.number().int().min(1).max(500).default(500), project_id: z.uuid().toLowerCase().optional(), cursor: z.string().optional() });

/** What changed since the cursor or, without one, everything that this person keeps in the phone. */
export async function pull(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const asked = queries.safeParse(Object.fromEntries(query));
  if (!asked.success) throw new AppError('VALIDATION_FAILED', 'No pudimos leer la solicitud.');
  const { limit, project_id, cursor: text } = asked.data;
  const everyProject = authorize(person, 'project.read') === 'organization';
  return withOrganization(db, person.organizationId, async (tx) => {
    const project_ids = await idsAfter(tx, 'projects', none, 100_000, everyProject ? {} : { among: person.projectIds });
    const answer = (changes: SyncChange[], cursor: Cursor | null, has_more: boolean) => ({ changes, next_cursor: cursor && write(cursor), has_more, project_ids, is_first: cursor?.full !== undefined });
    const allowed = (type: Type) => permissions[sources[type].action][person.role] !== undefined;
    if (project_id) {
      // A project that is new for this phone. Its later changes come with the cursor that it already has.
      authorizeProject(person, 'project.read', project_id);
      if (!project_ids.includes(project_id)) throw new AppError('NOT_FOUND', projects.messages.missing);
      const spent = !allowed('expense') ? [] : await expensesAfter(tx, none, projectRecords, operationalDays, { ...visibleExpenses(person), project_id });
      const parts: [Type, string[]][] = [['project', [project_id]], ['budget', [project_id]], ['crew', [project_id]], ['attendance', allowed('attendance') ? await daysAfter(tx, none, projectRecords, operationalDays, [project_id]) : []],
        ['daily_log', allowed('daily_log') ? await logsAfter(tx, none, projectRecords, operationalDays, [project_id]) : []], ['expense', spent],
        ['place', await placesOfProjects(tx, [project_id])], ['material', await materialsOfProjects(tx, [project_id])], ['purchase_order', allowed('purchase_order') ? await ordersAfter(tx, none, projectRecords, operationalDays, [project_id], true) : []], ['equipment', await equipmentOfProjects(tx, [project_id])]];
      return answer((await inOrder(parts.filter(([type]) => allowed(type)), ([type, ids]) => changesOf(tx, person, type, ids))).flat(), null, false);
    }

    const cursor: Cursor = text ? read(text, person) : { kinds: types.length, version: 4, organization: person.organizationId, role: person.role, at: Date.now(), log: await logEnd(tx), full: { type: types[0]!, after: none } };
    if (cursor.full) {
      const changes: SyncChange[] = [];
      let { type, after } = cursor.full;
      for (;;) {
        const source: Source = sources[type];
        const wanted = Math.min(limit - changes.length, source.batch ?? limit);
        const ids = !allowed(type) ? [] : source.next ? await source.next(tx, person, after, wanted) : await idsAfter(tx, source.table, after, wanted, { days: source.days, among: source.table === 'projects' ? project_ids : undefined });
        changes.push(...(await changesOf(tx, person, type, ids)));
        if (ids.length === wanted) return answer(changes, { ...cursor, full: { type, after: ids.at(-1)! } }, true);
        const next = types[types.indexOf(type) + 1];
        if (!next) return { ...answer(changes, { ...cursor, full: undefined }, true), is_first: true };
        [type, after] = [next, none];
      }
    }

    const now = Date.now();
    const rows = await listChanges(tx, cursor.log, limit + 1);
    const page = rows.slice(0, limit);
    const found = Object.fromEntries(types.map((type) => [type, new Set<string>()])) as Record<Type, Set<string>>;
    const moved = new Set<string>();
    for (const { entity_type, entity_id, project_id: project } of page) {
      for (const type of changedBy[entity_type as EntityType] ?? []) {
        const id = type === 'budget' || type === 'crew' ? project : entity_id;
        if (id && allowed(type) && (sources[type].table !== 'projects' || project_ids.includes(id))) found[type].add(id);
      }
      // A draft can go to another project, which its log does not say.
      if (entity_type === 'purchase_order' && !everyProject) moved.add(entity_id);
      // The change of an expense or a machine is logged in the project where it was.
      if ((entity_type === 'expense' || entity_type === 'equipment') && project && project_ids.includes(project) && !everyProject) moved.add(entity_id);
    }
    // The place of a project has its name.
    if (allowed('place')) for (const id of await placesOfProjects(tx, [...found.project])) found.place.add(id);
    // Whoever sees only their own expenses is not told about the rest.
    if (permissions['expense.read'][person.role] === 'own') for (const id of await expensesOfOthers(tx, [...moved], person.userId)) moved.delete(id);
    // A new name or category has no project of its own: it changes the list of each project where the worker is.
    if (allowed('crew')) for (const id of await projectsOfEmployees(tx, page.filter((one) => one.entity_type === 'employee' && !one.project_id).map((one) => one.entity_id))) if (project_ids.includes(id)) found.crew.add(id);
    const changes = (await inOrder(types, (type) => changesOf(tx, person, type, [...found[type]], moved))).flat();
    const last = page.at(-1);
    const has_more = rows.length > limit;
    return answer(changes, { ...cursor, at: has_more ? cursor.at : now, log: last ? [last.xid, last.seq] : cursor.log }, has_more);
  });
}

/** Deletes the old changes of every company. A phone that comes later downloads everything again. */
export async function forgetOldChanges(db: Database): Promise<void> {
  for (const organizationId of await organizationIds(db)) {
    await withContext({ request_id: crypto.randomUUID(), route: 'sync.forget', organization_id: organizationId }, () =>
      withOrganization(db, organizationId, (tx) => forgetChanges(tx, logDays)).catch(reportError)); // one company must not stop the others
  }
}
