import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { splitTaxIncluded } from '@/core/shared/money';
import { authorize, authorizeProject } from '@/core/shared/permissions';
import { clients } from '@/db/clients';
import { database, type Database } from '@/db/client';
import { closingEstimate, estimatedMoney, type RedoObstacle } from '@/db/estimates';
import { findOrganization } from '@/db/organizations';
import { findProject } from '@/db/projects';
import { collectedAdvance, contactOf, findReceivable, listReceivables, paymentsOf, receivableDetails, receivables, receivableViews, totalReceivables, type AccountFields, type Payment, type Receivable } from '@/db/receivables';
import { createRecord, editRecord, findRecord, findRecords, type Saved } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { optional, readFields, text } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { reminderOf } from '../domain/reminder';
import { reachReceivable } from './collect';

const invalid = 'Revisa los datos de la cuenta.';
const wrong = (field: string, message: string) => new AppError('VALIDATION_FAILED', invalid, { [field]: message });
const uuid = z.uuid().toLowerCase();
const details = { description: text(500).min(3, 'Escribe al menos 3 letras.'), due_date: z.iso.date('Elige la fecha en que vence.').refine((day) => day >= '2000-01-01', 'Revisa la fecha en que vence.') };
const common = { id: uuid, ...details, total_cents: z.int('Escribe cuánto te deben.').positive('Escribe un monto mayor a cero.').max(100_000_000_000_00, 'Revisa el monto: es demasiado grande.') };
/** An advance is always of a project, and its client owes it. The rest may be of anybody. */
const newAccount = z.discriminatedUnion('source_type', [
  z.strictObject({ ...common, source_type: z.literal('advance'), project_id: z.uuid('Elige la obra.').toLowerCase() }),
  z.strictObject({ ...common, source_type: z.literal('other'), project_id: optional(uuid).default(null), client_id: optional(uuid).default(null), debtor_name: optional(text(200)).default(null), has_invoice: z.boolean('Indica si lleva factura.') }),
], 'Elige si es un anticipo u otra cuenta.');
const edition = z.strictObject({ version: z.int().positive(), ...details });

/** An account that no estimate or advance of a quote created. The total includes VAT, like the money that will come in. */
export async function createReceivable(person: AuthContext, input: unknown, db: Database = database()): Promise<{ record: Saved<AccountFields>; created: boolean }> {
  const scope = authorize(person, 'income.create');
  const asked = readFields(newAccount, input, invalid);
  if (asked.project_id) authorizeProject(person, 'income.create', asked.project_id);
  else if (scope !== 'organization') throw wrong('project_id', 'Elige una obra.');
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const project = asked.project_id ? await findProject(tx, asked.project_id, true) : undefined;
    // What the server worked out the first time stays, even if the client or the rate changed since.
    const [before] = await findRecords(tx, receivables, [asked.id]);
    if (before) {
      const isSame = (['source_type', 'project_id', 'description', 'due_date', 'total_cents'] as const).every((name) => before[name] === asked[name])
        && (asked.source_type === 'advance' || ((asked.client_id ? before.client_id === asked.client_id : before.client_id === null && before.debtor_name === asked.debtor_name) && (project?.tax_kind === 'exempt' || asked.has_invoice === before.tax_cents > 0)));
      if (!isSame) throw new AppError('IDEMPOTENCY_CONFLICT', receivables.messages.duplicate);
      return { record: before, created: false };
    }
    if (project?.status === 'cancelled') throw new AppError('INVALID_TRANSITION', 'Esta obra está cancelada. No admite cuentas nuevas.');
    if (asked.source_type === 'other' && asked.client_id && asked.debtor_name) throw wrong('debtor_name', 'Elige un cliente o escribe el nombre, no los dos.');
    const clientId = asked.source_type === 'advance' ? project!.client_id : asked.client_id;
    const client = clientId ? await findRecord(tx, clients, clientId) : undefined;
    const debtor_name = client?.name ?? (asked.source_type === 'other' ? asked.debtor_name : null);
    if (!debtor_name) throw wrong('debtor_name', 'Escribe quién te debe o elige un cliente.');
    const rate = project?.tax_rate ?? (await findOrganization(tx, organizationId)).tax_rate;
    const hasTax = asked.source_type === 'advance' || asked.has_invoice;
    const tax = hasTax ? Number(splitTaxIncluded(BigInt(asked.total_cents), rate).tax) : 0;
    const { source_type, project_id, description, due_date, total_cents } = asked;
    return createRecord(tx, receivables, { organizationId, userId, ...(project_id && { projectId: project_id }) }, asked.id,
      { source_type, project_id, description, due_date, total_cents, tax_cents: tax, subtotal_cents: total_cents - tax, client_id: clientId, debtor_name }, `Creó la cuenta por cobrar: ${description}.`);
  });
}

/** Its text and its date. The one of an estimate keeps what the client signed. */
export async function editReceivable(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<Receivable> {
  authorize(person, 'income.update');
  const { version, ...fields } = readFields(edition, input, invalid);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const { project_id } = await reachReceivable(tx, person, id);
    if (project_id) await findProject(tx, project_id, true);
    const account = (await findReceivable(tx, id, true))!;
    if (account.source_type !== 'advance' && account.source_type !== 'other') throw new AppError('INVALID_TRANSITION', 'Esta cuenta viene de otro documento. Sus datos se cambian ahí.');
    if (account.status === 'paid' || account.status === 'cancelled') throw new AppError('INVALID_TRANSITION', account.status === 'paid' ? 'Esta cuenta ya está pagada.' : 'Esta cuenta está cancelada.', undefined, account);
    await editRecord(tx, receivableDetails, { organizationId, userId, ...(project_id && { projectId: project_id }) }, account.id, version, fields, `Editó la cuenta por cobrar: ${fields.description}.`);
    return (await findReceivable(tx, account.id))!;
  });
}

const filters = z.object({ view: z.enum(receivableViews).default('pending'), project_id: uuid.optional(), q: z.string().trim().max(100).default('') });
/** What is owed, with the totals of today. */
export async function getReceivables(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'income.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const filter = { ...readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.'), projectIds };
  return withOrganization(db, person.organizationId, async (tx) => {
    const { today } = await companyDays(tx, person.organizationId, null);
    return { ...toPage(await listReceivables(tx, page, filter, today), page, ({ due_date }) => due_date), today, totals: await totalReceivables(tx, filter, today) };
  });
}

/** What the client would pay twice: an advance that arrives after the last estimate, so none returns it. The amount is of the project, already paid and without VAT. */
export type LateAdvance = { estimate_id: string; folio: string; collected_cents: number; obstacle: RedoObstacle | null };
async function lateAdvance(tx: Transaction, { project_id, source_type, status, subtotal_cents }: Receivable, payments: Payment[]): Promise<LateAdvance | null> {
  if (!project_id || source_type !== 'advance' || status === 'cancelled') return null;
  const last = await closingEstimate(tx, project_id);
  if (!last) return null;
  const left = (await collectedAdvance(tx, project_id)) - (await estimatedMoney(tx, project_id)).amortized;
  // An estimate may have returned it already, and then a payment did not arrive: collecting it again is not late.
  const settled = payments.reduce((sum, one) => (one.cancelled_at ? sum : sum + one.subtotal_cents + one.withheld_cents), 0);
  const pending = status === 'paid' ? 0 : subtotal_cents - settled;
  if (left + BigInt(pending) <= 0n) return null;
  return { estimate_id: last.id, folio: last.folio, collected_cents: Number(left > 0n ? left : 0n), obstacle: last.obstacle };
}

/** With its payments, the message to remind it while something is owed, and whether an advance came too late to return it. */
export async function getReceivable(person: AuthContext, id: string, db: Database = database()) {
  return withOrganization(db, person.organizationId, async (tx) => {
    const account = await reachReceivable(tx, person, id);
    const { today } = await companyDays(tx, person.organizationId, null);
    const reminder = account.pending_cents > 0 ? reminderOf({ ...account, ...(await contactOf(tx, account.id)) }, today) : null;
    const payments = await paymentsOf(tx, account.id);
    return { ...account, payments, reminder, late_advance: await lateAdvance(tx, account, payments) };
  });
}
