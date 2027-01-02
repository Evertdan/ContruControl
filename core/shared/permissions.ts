import { AppError } from './errors.ts';

export const roles = ['admin', 'manager', 'resident', 'accountant'] as const;
export type Role = (typeof roles)[number];
/**
 * Which records an action reaches: all, those of the person's projects, or those the person
 * created. If the record belongs to a project, `own` also needs the person to still be in it.
 */
export type Scope = 'organization' | 'assigned' | 'own';
/** `readOnlySince` is when the plan of the company ended. From then on, everything can be read and nothing changed. */
export type Person = { role: Role; projectIds: string[]; readOnlySince?: string | undefined; /** Its data is already being erased: read only too, and nothing captured before enters. */ isBeingErased?: boolean; /** Plans can already be paid from the app. */ canHire?: boolean };
type Rule = Partial<Record<Role, Scope>>;

const all = 'organization';
const everywhere = { admin: all, manager: all, accountant: all } satisfies Rule;
const office = { admin: all, manager: all } satisfies Rule;
const site = { admin: all, manager: 'assigned', resident: 'assigned' } satisfies Rule;
const books = { admin: all, accountant: all } satisfies Rule;
const managed = { admin: all, manager: 'assigned' } satisfies Rule;
const accounts = { admin: all, manager: 'assigned', accountant: all } satisfies Rule;
const everyone = { admin: all, manager: 'assigned', resident: 'assigned', accountant: all } satisfies Rule;

/** Matrix of docs/07-permisos-y-seguridad.md. A role that is not listed cannot do it. */
const matrix = {
  'dashboard.read': everyone,
  'dashboard.read_money': accounts,
  'client.read': everywhere,
  'client.write': office,
  'concept.read': everywhere,
  'concept.write': office,
  'quote.read': everywhere,
  'quote.create': office,
  'quote.update': { admin: all, manager: 'own' },
  'project.read': everyone,
  'project.read_costs': accounts,
  'project.create': office,
  'project.update': managed,
  'budget.read': everyone,
  'budget.update': managed,
  'expense.read': { ...everyone, resident: 'own' },
  'expense.create': everyone,
  'expense.update': books,
  // Up to the manager's limit, and never one's own unless Admin.
  'expense.approve': managed,
  'expense.request_correction': managed,
  // Only a rejected one, by whoever captured it.
  'expense.resubmit': { admin: all, manager: 'own', resident: 'own', accountant: all },
  'income.read': accounts,
  'income.create': accounts,
  'income.update': books,
  'worker.read': { ...everywhere, resident: 'assigned' },
  'worker.read_wage': everywhere,
  'worker.write': office,
  'attendance.read': everyone,
  'attendance.write': site,
  'payroll.read': accounts,
  'payroll.write': books,
  'payroll.close': books,
  'daily_log.read': site,
  'daily_log.create': site,
  'daily_log.close': site,
  'estimate.read': everyone,
  'estimate.create': site,
  'estimate.update': { ...site, resident: 'own' },
  'estimate.send': managed,
  'estimate.sign_paper': { admin: all },
  'estimate.review': managed,
  'estimate.collect': accounts,
  'supplier.read': { ...everywhere, resident: all },
  'supplier.create': { ...office, resident: all },
  'supplier.update': office,
  'supplier.archive': { admin: all },
  // A resident needs the prices to place an order, and learns the new ones.
  'product.read': { ...everywhere, resident: all },
  'product.write': { ...office, resident: all },
  'product.update': office,
  // Or a resident would lower a price to avoid the approval of an order.
  'product.lower_price': office,
  'order.read': everyone,
  'order.create': site,
  'order.update': { ...site, resident: 'own' },
  'order.share': site,
  'order.approve': managed,
  'order.receive': site,
  'order.pay': books,
  'payable.read': books,
  'payable.cancel': { admin: all },
  // The catalog of materials is of the whole company; the stock goes by place.
  'material.read': { ...everywhere, resident: all },
  'material.write': office,
  'inventory.read': everyone,
  'warehouse.write': office,
  'inventory.move': site,
  'inventory.adjust': managed,
  'equipment.read': { ...everywhere, resident: 'assigned' },
  'equipment.read_costs': everywhere,
  'equipment.write': office,
  'equipment.use': site,
  // The hours of a machine that has a project would be paid by nobody.
  'equipment.use_without_project': { admin: all },
  'equipment.void_use': { admin: all },
  'simulator.use': office,
  'simulator.write': office,
  'profile.update': { admin: 'own', manager: 'own', resident: 'own', accountant: 'own' },
  'organization.read': office,
  'organization.update': { admin: all },
  // Whoever stops paying can still take their data and leave.
  'organization.export': { admin: all },
  'organization.close': { admin: all },
  'team.manage': { admin: all },
} satisfies Record<string, Rule>;

export type Action = keyof typeof matrix;
export const permissions: Record<Action, Rule> = matrix;

/** What a person needs to read each kind of record, and so its activity. A new kind must be added here. */
export const readers = {
  asset: 'inventory.read', attendance: 'attendance.read', budget_category: 'project.read_costs', budget_item: 'project.read_costs', client: 'client.read', concept: 'concept.read', daily_log: 'daily_log.read', employee: 'worker.read', equipment: 'equipment.read', estimate: 'project.read_costs', expense: 'expense.read', income: 'income.read', material: 'material.read', organization: 'organization.read', payable: 'payable.read', product: 'product.read', purchase_order: 'order.read', project: 'project.read', quote: 'quote.read', quote_template: 'concept.read', receivable: 'income.read', simulation: 'simulator.use', salary_advance: 'payroll.read', stock_movement: 'inventory.read', supplier: 'supplier.read', warehouse: 'inventory.read', payroll_item: 'payroll.read', payroll_period: 'payroll.read',
} as const satisfies Record<string, Action>;
export type EntityType = keyof typeof readers;

/** What still works without a plan, besides reading: it changes nothing of the company. */
const harmless: Action[] = ['simulator.use', 'profile.update', 'organization.export', 'organization.close'];
const isBlocked = ({ readOnlySince }: Pick<Person, 'readOnlySince'>, action: Action) => readOnlySince !== undefined && !action.includes('.read') && !harmless.includes(action);
/** Refuses any change of a company whose plan ended. */
export function refuseReadOnly({ readOnlySince, isBeingErased, canHire }: Pick<Person, 'readOnlySince' | 'isBeingErased' | 'canHire'>): void {
  if (isBeingErased) throw new AppError('SUBSCRIPTION_READ_ONLY', 'El borrado de los datos de esta empresa ya empezó. Ya no se puede agregar ni cambiar nada.');
  if (readOnlySince) throw new AppError('SUBSCRIPTION_READ_ONLY', `Tu plan terminó. Puedes consultar y exportar; para capturar se necesita un plan activo${canHire ? '. Un Admin puede verlo en Ajustes, en Plan y pago.' : ', y todavía no se puede contratar desde la app.'}`);
}
/** The clock of a phone can be wrong, so what it says it captured before is not accepted for ever. */
const lateDays = 30;
/** The person as they were when they captured something: what was captured before the plan ended is accepted, if it arrives within those days. */
export const asOf = <One extends Person>(person: One, capturedAt: string | null | undefined, now: Date): One =>
  person.readOnlySince && !person.isBeingErased && capturedAt && Date.parse(capturedAt) < Date.parse(person.readOnlySince) && now.getTime() <= Date.parse(person.readOnlySince) + lateDays * 86_400_000 ? { ...person, readOnlySince: undefined } : person;

/** The scope of an action for this person; the query must turn it into a filter. */
export function authorize(person: Pick<Person, 'role' | 'readOnlySince' | 'isBeingErased' | 'canHire'>, action: Action): Scope {
  const scope = permissions[action][person.role];
  if (!scope) throw new AppError('FORBIDDEN', 'Tu rol no permite hacer esto.');
  if (isBlocked(person, action)) refuseReadOnly(person);
  return scope;
}

/**
 * Checks an action on one project. Without the role it answers 403; with it, a project the person
 * is not in answers 404, the same as one that does not exist. The company is the query's filter.
 */
export function authorizeProject(person: Person, action: Action, projectId: string): Scope {
  const scope = authorize(person, action);
  if (scope !== 'organization' && !person.projectIds.includes(projectId)) throw new AppError('NOT_FOUND', 'No encontramos esta obra.');
  return scope;
}

/** Whether an action of this person reaches one record that was already found in their company. */
export function reaches(person: Person & { userId: string }, action: Action, record: { projectId: string | null; createdBy: string }): boolean {
  const scope = isBlocked(person, action) ? undefined : permissions[action][person.role];
  if (!scope || scope === 'organization') return scope === 'organization';
  if (record.projectId ? !person.projectIds.includes(record.projectId) : scope === 'assigned') return false;
  return scope === 'assigned' || record.createdBy === person.userId;
}
