import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { splitTaxIncluded } from '@/core/shared/money';
import { authorize, authorizeProject, reaches, type Role } from '@/core/shared/permissions';
import { categories, categorySpending } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { findOrganization } from '@/db/organizations';
import { findProject, type SavedProject } from '@/db/projects';
import { createRecord, findRecord, findRecords } from '@/db/records';
import { lockOperation } from '@/db/sync';
import { withOrganization, type Transaction } from '@/db/tenant';
import { chargeProject, companyDays, expenses, listExpenses, spentOn, type Expense, type ExpenseFields } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { approverOf, expenseCategories, paymentMethods, type ExpenseCategory, type PaymentMethod } from '../domain/expense';

const invalid = 'Revisa los datos del gasto.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const keys = <Key extends string>(options: Record<Key, string>) => Object.keys(options) as [Key, ...Key[]];

/** What the person captures. The server works out the rest. */
export const expenseFields = z.strictObject({
  total_cents: z.int('Escribe cuánto pagaste.').positive('Escribe un monto mayor a cero.').max(100_000_000_000_00, 'Revisa el monto: es demasiado grande.'),
  has_invoice: z.boolean('Indica si tienes factura.'),
  /** Only to match an invoice whose VAT is not the usual one. */
  tax_cents: z.int('Escribe el IVA de la factura.').nonnegative('Escribe un IVA de cero o más.').optional(),
  category: z.enum(keys<ExpenseCategory>(expenseCategories), 'Elige una categoría.'),
  payment_method: z.enum(keys<PaymentMethod>(paymentMethods), 'Elige la forma de pago.'),
  description: text(500).min(3, 'Escribe al menos 3 letras.'),
  occurred_on: z.iso.date('Elige la fecha del gasto.').refine((day) => day >= '2000-01-01', 'Revisa la fecha del gasto.'),
  project_id: optional(uuid).default(null),
  budget_category_id: optional(uuid).default(null),
});
const captured = expenseFields.extend({ id: uuid, type: z.literal('expense') });
type Captured = z.infer<typeof expenseFields>;

/** The VAT of the invoice, or the one that the rate of the company gives. */
function amounts({ total_cents, has_invoice, tax_cents }: Captured, taxRate: string) {
  if (!has_invoice && tax_cents) throw wrong('tax_cents', 'Un gasto sin factura no lleva IVA.');
  const tax = !has_invoice ? 0 : (tax_cents ?? Number(splitTaxIncluded(BigInt(total_cents), taxRate).tax));
  if (tax >= total_cents) throw wrong('tax_cents', 'El IVA debe ser menor al total.');
  return { total_cents, tax_cents: tax, subtotal_cents: total_cents - tax };
}

/** The same capture that arrives again. Its VAT, approver and folio were decided the first time. */
function isSame(saved: Expense, person: AuthContext, asked: z.infer<typeof captured>) {
  const { tax_cents, ...rest } = asked;
  return saved.created_by === person.userId && (tax_cents === undefined || saved.tax_cents === tax_cents) && (Object.keys(rest) as (keyof typeof rest)[]).every((name) => saved[name] === rest[name]);
}

/** Whose expense it is and where it goes, for whoever saves it now. */
export function authorizeExpense(person: AuthContext, action: 'expense.create' | 'expense.update' | 'expense.resubmit', projectId: string | null) {
  const scope = authorize(person, action);
  if (projectId) authorizeProject(person, 'expense.create', projectId);
  // Without a project, only who sees the whole company could find it later.
  else if (scope !== 'organization') throw wrong('project_id', 'Elige una obra.');
}

async function checkBudgetCategory(tx: Transaction, { project_id, budget_category_id }: Captured) {
  if (!budget_category_id) return;
  const [line] = await findRecords(tx, categories, [budget_category_id]);
  if (!project_id || line?.project_id !== project_id) throw wrong('budget_category_id', 'Elige una partida de esta obra.');
}

type Author = { userId: string; role: Role | undefined };
/** Checks what was captured, with its project already locked, and works out its amounts and who approves it. */
export async function settle(tx: Transaction, organizationId: string, author: Author, asked: Captured, project: SavedProject | undefined, except?: string) {
  const { today, stopped } = await companyDays(tx, organizationId, project?.status_changed_at ?? null);
  if (asked.occurred_on > today) throw wrong('occurred_on', 'La fecha no puede ser futura.');
  // The capture keeps the day and not the hour, so the day of the change still counts.
  if (project && project.status !== 'active' && (!stopped || asked.occurred_on > stopped)) throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. Solo acepta gastos hasta el día en que se detuvo.');
  await checkBudgetCategory(tx, asked);
  const company = await findOrganization(tx, organizationId);
  const money = amounts(asked, company.tax_rate);
  const spent = await spentOn(tx, { userId: author.userId, projectId: asked.project_id, day: asked.occurred_on, except });
  const needed = approverOf(author.role, money.total_cents, spent, company);
  // A manager only reaches what belongs to a project.
  return { today, fields: { ...asked, ...money, required_approver: needed && !asked.project_id ? ('admin' as const) : needed } };
}

/** One at a time: two expenses that arrive together must not both be under the limit of the day. */
export const lockExpenses = async (tx: Transaction, organizationId: string, userId: string, projectId: string | null): Promise<SavedProject | undefined> =>
  projectId ? findProject(tx, projectId, true) : void (await lockOperation(tx, `expense ${organizationId} ${userId}`));

/** Saves an expense. Within the limit of the company it is approved at once; over it, it waits for someone else. */
export async function createExpense(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Expense; created: boolean }> {
  authorize(person, 'expense.create');
  const asked = readFields(captured, input, invalid);
  authorizeExpense(person, 'expense.create', asked.project_id);
  const { organizationId, userId, role } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await lockExpenses(tx, organizationId, userId, asked.project_id);
    const [before] = (await findRecords(tx, expenses, [asked.id])) as unknown as Expense[];
    if (before) {
      if (!isSame(before, person, asked)) throw new AppError('IDEMPOTENCY_CONFLICT', expenses.messages.duplicate);
      return { record: before, created: false };
    }
    const { id, type, ...rest } = asked;
    const { today, fields: settled } = await settle(tx, organizationId, { userId, role }, rest, project);
    const folio = await nextFolio(tx, organizationId, 'transaction', today);
    const fields: ExpenseFields = { ...settled, type, folio, decision_reason: null, decided_by: null, status: settled.required_approver ? 'pending' : 'approved' };
    const { record, created } = await createRecord(tx, expenses, { organizationId, userId, projectId: asked.project_id ?? undefined }, id, fields, `Registró el gasto ${folio}: ${asked.description}.`);
    if (record.status === 'approved' && record.project_id) await chargeProject(tx, { organizationId, userId }, record);
    return { record: record as unknown as Expense, created };
  });
}

const isVisible = (person: AuthContext, one: Expense) => one.type === 'expense' && reaches(person, 'expense.read', { projectId: one.project_id, createdBy: one.created_by });

/** Which expenses this person can see. */
export function visibleExpenses(person: AuthContext) {
  const scope = authorize(person, 'expense.read');
  return { projectIds: scope === 'organization' ? undefined : person.projectIds, userId: scope === 'own' ? person.userId : undefined };
}

/** The ones that this person can see among these, for the phone. */
export const readExpenses = async (tx: Transaction, person: AuthContext, ids: string[]): Promise<Expense[]> =>
  ((await findRecords(tx, expenses, ids)) as unknown as Expense[]).filter((one) => isVisible(person, one));

/** An expense that this person cannot see answers the same as one that does not exist. */
export async function findExpense(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Expense> {
  const record = (await findRecord(tx, expenses, id, lock)) as unknown as Expense;
  if (!isVisible(person, record)) throw new AppError('NOT_FOUND', expenses.messages.missing);
  return record;
}

/** With what its budget category has spent, for whoever can see costs and has to approve it. */
export async function getExpense(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'expense.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const record = await findExpense(tx, person, id);
    const seesCosts = reaches(person, 'project.read_costs', { projectId: record.project_id, createdBy: record.created_by });
    return seesCosts ? { ...record, budget_line: record.budget_category_id && (await categorySpending(tx, record.budget_category_id)) } : record;
  });
}

const filters = z.object({ project_id: uuid.optional(), status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional() });

export async function getExpenses(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const visible = visibleExpenses(person);
  const page = readPage(query);
  const asked = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  return withOrganization(db, person.organizationId, async (tx) => toPage(await listExpenses(tx, page, { ...asked, ...visible }), page, ({ occurred_on }) => occurred_on));
}
