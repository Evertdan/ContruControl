import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { costOf } from '@/core/shared/cost-vat';
import { AppError } from '@/core/shared/errors';
import { splitTaxIncluded } from '@/core/shared/money';
import { authorize, authorizeProject, permissions, reaches, type Role } from '@/core/shared/permissions';
import { payments } from '@/db/advances';
import { categories, categorySpending } from '@/db/budget';
import { database, type Database } from '@/db/client';
import { nextFolio } from '@/db/folios';
import { findOrganization } from '@/db/organizations';
import { findProject, type SavedProject } from '@/db/projects';
import { createRecord, findRecord, findRecords } from '@/db/records';
import { lockOperation } from '@/db/sync';
import { filesOf } from '@/db/files';
import { hasOpenAccount, waitsForApproval } from '@/db/receivables';
import { withOrganization, type Transaction } from '@/db/tenant';
import { captureDays, chargeProject, companyDays, type Expense, type ExpenseFields, expenses, incomes, isFuelExpense, listMovements, movementNames, spentOn } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { approverOf, expenseCategories, incomeCategories, paymentMethods, type ExpenseCategory, type IncomeCategory, type PaymentMethod } from '../domain/expense';

const invalid = 'Revisa los datos del gasto.';
const invalidIncome = 'Revisa los datos del ingreso.';
const wrong = (field: string, message: string, title = invalid) => new AppError('VALIDATION_FAILED', title, { [field]: message });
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
  occurred_on: z.iso.date('Elige la fecha.').refine((day) => day >= '2000-01-01', 'Revisa la fecha.'),
  project_id: optional(uuid).default(null),
  budget_category_id: optional(uuid).default(null),
});
const captured = expenseFields.extend({ id: uuid, type: z.literal('expense') });
const capturedIncome = expenseFields.omit({ budget_category_id: true }).extend({
  id: uuid, type: z.literal('income'), category: z.enum(keys<IncomeCategory>(incomeCategories), 'Elige una categoría.'),
  total_cents: z.int('Escribe cuánto recibiste.').positive('Escribe un monto mayor a cero.').max(100_000_000_000_00, 'Revisa el monto: es demasiado grande.'),
});
type Captured = z.infer<typeof expenseFields>;
type Capture = Omit<Captured, 'category' | 'budget_category_id'>;

/** The VAT of the invoice, or the one that the rate of the company gives. */
function amounts({ total_cents, has_invoice, tax_cents }: Capture, taxRate: string) {
  if (!has_invoice && tax_cents) throw wrong('tax_cents', 'Sin factura no hay IVA.');
  const tax = !has_invoice ? 0 : (tax_cents ?? Number(splitTaxIncluded(BigInt(total_cents), taxRate).tax));
  if (tax >= total_cents) throw wrong('tax_cents', 'El IVA debe ser menor al total.');
  // A supplier of another region may charge the general rate. Each line of an invoice is rounded, so its VAT may pass by some cents.
  const rate = Number(taxRate) > 0.16 ? taxRate : '0.16';
  if (tax > Number(splitTaxIncluded(BigInt(total_cents), rate).tax) + 1_00) throw wrong('tax_cents', 'Ese IVA es mayor que el de la factura. Revísalo.');
  return { total_cents, tax_cents: tax, subtotal_cents: total_cents - tax };
}

/** The same capture that arrives again. Its VAT, approver and folio were decided the first time. */
function isSame(saved: Expense, person: AuthContext, asked: z.infer<typeof captured> | z.infer<typeof capturedIncome>) {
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

export async function checkBudgetCategory(tx: Transaction, { project_id, budget_category_id }: Pick<Captured, 'project_id' | 'budget_category_id'>) {
  if (!budget_category_id) return;
  const [line] = await findRecords(tx, categories, [budget_category_id]);
  if (!project_id || line?.project_id !== project_id) throw wrong('budget_category_id', 'Elige una partida de esta obra.');
}

type Author = { userId: string; role: Role | undefined };
/** Checks when it happened and works out its amounts. */
async function measure(tx: Transaction, organizationId: string, asked: Capture, project?: SavedProject, title = invalid) {
  const { today, stopped } = await companyDays(tx, organizationId, project?.status_changed_at ?? null);
  if (asked.occurred_on > today) throw wrong('occurred_on', 'La fecha no puede ser futura.', title);
  const company = await findOrganization(tx, organizationId);
  return { today, stopped, company, money: amounts(asked, company.tax_rate) };
}

/** Everything that the server decides about an expense, also who approves it. */
export async function settle(tx: Transaction, organizationId: string, author: Author, asked: Captured, project: SavedProject | undefined, except?: string) {
  const { today, stopped, company, money } = await measure(tx, organizationId, asked, project);
  // The capture keeps the day and not the hour, so the day of the change still counts.
  if (project && project.status !== 'active' && (!stopped || asked.occurred_on > stopped)) throw new AppError('INVALID_TRANSITION', 'Esta obra está detenida. Solo acepta gastos hasta el día en que se detuvo.');
  await checkBudgetCategory(tx, asked);
  const spent = await spentOn(tx, { organizationId, userId: author.userId, projectId: asked.project_id, day: asked.occurred_on, except });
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
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await lockExpenses(tx, organizationId, userId, asked.project_id);
    const [before] = (await findRecords(tx, expenses, [asked.id])) as unknown as Expense[];
    if (before) {
      if (!isSame(before, person, asked)) throw new AppError('IDEMPOTENCY_CONFLICT', expenses.messages.duplicate);
      return { record: before, created: false };
    }
    return { record: await addExpense(tx, person, asked, project), created: true };
  });
}

/** Saves an expense that is new, of its own or of the record that it comes from. `project` is already locked. */
export async function addExpense(tx: Transaction, person: AuthContext, { id, type, ...asked }: z.infer<typeof captured>, project: SavedProject | undefined, source?: { source_type: string; source_id: string }, is_fuel = false): Promise<Expense> {
  const { organizationId, userId, role } = person;
  const { today, fields: settled } = await settle(tx, organizationId, { userId, role }, asked, project);
  const folio = await nextFolio(tx, organizationId, 'transaction', today);
  const fields: ExpenseFields = { ...settled, type, folio, decision_reason: null, decided_by: null, status: settled.required_approver ? 'pending' : 'approved' };
  const author = { organizationId, userId, projectId: asked.project_id ?? undefined };
  const summary = `Registró el gasto ${folio}: ${asked.description}.`;
  const { record } = source ? await createRecord(tx, payments, author, id, { ...fields, ...source }, summary) : await createRecord(tx, expenses, author, id, fields, summary);
  if (record.status === 'approved' && project) await chargeProject(tx, author, record, { tax_kind: project.tax_kind, is_fuel: is_fuel || asked.category === 'fuel' });
  return record as unknown as Expense;
}

/** Saves money that came in. Nobody has to approve it, and it changes no cost. A finished project still collects. */
export async function createIncome(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Expense; created: boolean }> {
  const scope = authorize(person, 'income.create');
  const asked = readFields(capturedIncome, input, invalidIncome);
  if (asked.project_id) authorizeProject(person, 'income.create', asked.project_id);
  else if (scope !== 'organization') throw wrong('project_id', 'Elige una obra.', invalidIncome);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = await lockExpenses(tx, organizationId, userId, asked.project_id);
    const [before] = (await findRecords(tx, incomes, [asked.id])) as unknown as Expense[];
    if (before) {
      if (!isSame(before, person, asked)) throw new AppError('IDEMPOTENCY_CONFLICT', incomes.messages.duplicate);
      return { record: before, created: false };
    }
    // Written here too, the same money would be counted twice and the account would stay open.
    if (asked.project_id && (asked.category === 'advance' || asked.category === 'estimate') && (await hasOpenAccount(tx, asked.project_id, asked.category))) throw wrong('category', 'Esta obra tiene una cuenta por cobrar de este tipo. Registra ahí el cobro.', invalidIncome);
    // Its account opens when it is approved, and that same money would be collected again there.
    if (asked.project_id && asked.category === 'estimate' && (await waitsForApproval(tx, asked.project_id))) throw wrong('category', 'Esta obra tiene una estimación sin aprobar. Registra el cobro en su cuenta cuando se apruebe.', invalidIncome);
    const { today, money: withTax } = await measure(tx, organizationId, asked, undefined, invalidIncome);
    const money = project?.tax_kind === 'exempt' ? amounts(asked, '0') : withTax;
    const folio = await nextFolio(tx, organizationId, 'transaction', today);
    const { id, ...rest } = asked;
    const fields: ExpenseFields = { ...rest, ...money, folio, budget_category_id: null, status: 'approved', required_approver: null, decision_reason: null, decided_by: null };
    const { record, created } = await createRecord(tx, incomes, { organizationId, userId, projectId: asked.project_id ?? undefined }, id, fields, `Registró el ingreso ${folio}: ${asked.description}.`);
    return { record: record as unknown as Expense, created };
  });
}

const sees = (person: AuthContext, one: Expense) => reaches(person, `${one.type}.read`, { projectId: one.project_id, createdBy: one.created_by });
const isVisible = (person: AuthContext, one: Expense) => one.type === 'expense' && sees(person, one);

/** Which expenses this person can see. */
export function visibleExpenses(person: AuthContext) {
  const scope = authorize(person, 'expense.read');
  return { projectIds: scope === 'organization' ? undefined : person.projectIds, userId: scope === 'own' ? person.userId : undefined };
}

/** The ones that this person can see among these, for the phone, which needs the day of the capture to add up the limit. */
export async function readExpenses(tx: Transaction, person: AuthContext, ids: string[]): Promise<(Expense & { captured_on?: string })[]> {
  const seen = ((await findRecords(tx, expenses, ids)) as unknown as Expense[]).filter((one) => isVisible(person, one));
  const days = await captureDays(tx, seen.map(({ id }) => id));
  return seen.map((one) => ({ ...one, captured_on: days.get(one.id) }));
}

/** An expense that this person cannot see answers the same as one that does not exist. */
export async function findExpense(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Expense> {
  const record = (await findRecord(tx, expenses, id, lock)) as unknown as Expense;
  if (!isVisible(person, record)) throw new AppError('NOT_FOUND', expenses.messages.missing);
  return record;
}

/** An expense or an income. One that this person cannot see answers the same as one that does not exist. */
export async function findMovement(tx: Transaction, person: AuthContext, id: string, lock = false): Promise<Expense> {
  const record = (await findRecord(tx, expenses, id, lock)) as unknown as Expense;
  if (!sees(person, record)) throw new AppError('NOT_FOUND', expenses.messages.missing);
  return record;
}

/** What approving an expense will charge to its project. Once it is approved, its cost is the one that was saved. */
async function pendingCost(tx: Transaction, one: Expense): Promise<{ cost_cents?: number }> {
  if (one.type !== 'expense' || one.status !== 'pending' || !one.project_id) return {};
  const { tax_kind } = await findProject(tx, one.project_id);
  return { cost_cents: costOf({ ...one, tax_kind, is_fuel: await isFuelExpense(tx, one.id) }) };
}

/** An expense or an income with its receipts and names. Whoever can see costs also gets what its budget category has spent and what a pending one will cost. */
export async function getMovement(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'expense.read');
  return withOrganization(db, person.organizationId, async (tx) => {
    const record = { ...(await findMovement(tx, person, id)), files: (await filesOf(tx, 'transaction', id)).map(({ id: fileId, name, type, size, status, width, height }) => ({ id: fileId, name, type, size, status, width, height })), names: await movementNames(tx, id) };
    const seesCosts = reaches(person, 'project.read_costs', { projectId: record.project_id, createdBy: record.created_by });
    return seesCosts ? { ...record, budget_line: record.budget_category_id && (await categorySpending(tx, record.budget_category_id)), ...(await pendingCost(tx, record)) } : record;
  });
}

const cents = z.string().regex(/^\d{1,15}$/).transform(Number).optional();
const day = z.iso.date().refine((one) => one >= '2000-01-01').optional();
const filters = z.object({
  type: z.enum(['expense', 'income']).optional(), status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(), category: z.string().optional(),
  project_id: uuid.optional(), budget_category_id: uuid.optional(), from: day, to: day, min_cents: cents, max_cents: cents, q: text(100).default(''),
});

/** Who cannot see incomes gets only expenses. The scope of both is the same for everyone else. */
export async function getMovements(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const visible = visibleExpenses(person);
  const page = readPage(query);
  const { type, ...asked } = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  const types = (['expense', 'income'] as const).filter((one) => (!type || one === type) && permissions[`${one}.read`][person.role]);
  return withOrganization(db, person.organizationId, async (tx) => toPage(await listMovements(tx, page, { ...asked, ...visible, types }), page, ({ occurred_on }) => occurred_on));
}
