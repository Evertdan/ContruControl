import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { getClients } from '@/core/clients/application/clients';
import { fileServices } from '@/core/files/application/files';
import { drawReport, layout, type Report } from '@/core/finance/application/draw-report';
import { getPayables } from '@/core/finance/application/payables';
import { getReceivables } from '@/core/finance/application/receivables';
import { categoryNames, flowTitle, getClientsReport, getFlowReport } from '@/core/finance/application/reports';
import { getPeriod } from '@/core/people/application/payroll';
import { compareSimulations } from '@/core/simulator/application/simulations';
import { formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { beforeTaxes, profitLeavesOut } from '@/core/shared/legends';
import { reportCompany } from '@/db/reports';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization } from '@/db/tenant';
import type { Database } from '@/db/client';
import { readFields } from '@/lib/server/fields';
import { money, readLogo } from '@/lib/server/pdf';
import { writeCsv, writeExcel, type Cell, type Column, type Table } from '@/lib/server/spreadsheet';

/** A list of this size opens anywhere; a bigger one is filtered first. */
const [maxRows, pageSize] = [5000, 100];
type List = { title: string; about: string; /** For what must not leave the company. */ tag?: string; tables: Table[]; notes?: string[]; total?: { label: string; cents: number } };
type Read = (person: AuthContext, query: URLSearchParams, db: Database) => Promise<List>;

const text = (title: string): Column => ({ title, kind: 'text' });
const cents = (title: string): Column => ({ title, kind: 'money' });
const number = (title: string): Column => ({ title, kind: 'number' });
const day = (title: string): Column => ({ title, kind: 'date' });
const named = (names: Record<string, string>, key: string) => names[key] ?? 'Otros';

/** Every page of a list, read as the person sees it: with its permissions and its filters. */
async function every<Page extends { data: unknown[]; next_cursor: string | null }>(query: URLSearchParams, read: (query: URLSearchParams) => Promise<Page>): Promise<{ rows: Page['data']; first: Page }> {
  const next = new URLSearchParams(query);
  next.set('limit', String(pageSize));
  const first = await read(next);
  const rows: Page['data'] = [...first.data];
  for (let cursor = first.next_cursor; cursor;) {
    if (rows.length >= maxRows) throw new AppError('VALIDATION_FAILED', 'La lista pasa de 5,000 registros. Fíltrala para exportarla.');
    next.set('cursor', cursor);
    const page = await read(next);
    rows.push(...page.data);
    cursor = page.next_cursor;
  }
  return { rows, first };
}
const count = (some: unknown[], one: string, many: string) => `${some.length.toLocaleString('es-MX')} ${some.length === 1 ? one : many}`;

const accountStates = { paid: 'Pagada', cancelled: 'Cancelada', overdue: 'Vencida', soon: 'Próxima', later: 'Al corriente' };
const lists = {
  clients: async (person, query, db) => {
    const { rows, first } = await every(query, (page) => getClients(person, page, db));
    return {
      title: 'Clientes', about: count(rows, 'cliente', 'clientes'), total: { label: 'Por cobrar', cents: first.totals.balance_cents },
      tables: [{ name: 'Clientes', columns: [text('Cliente'), text('Contacto'), text('Teléfono'), number('Activas'), number('Suspendidas'), cents('Contratado sin IVA'), cents('Por cobrar')], rows: rows.map((one) => [one.name, one.contact_name, one.phone, one.active_projects, one.suspended_projects, one.contract_cents, one.balance_cents]) }],
    };
  },
  receivables: async (person, query, db) => {
    const { rows } = await every(query, (page) => getReceivables(person, page, db));
    return {
      title: 'Cuentas por cobrar', about: count(rows, 'cuenta', 'cuentas'), total: { label: 'Saldo', cents: rows.reduce((sum, { pending_cents }) => sum + pending_cents, 0) },
      tables: [{ name: 'Cuentas por cobrar', columns: [text('Cuenta'), text('Cliente'), text('Obra'), day('Vence'), cents('Total'), cents('Saldo'), text('Estado')], rows: rows.map((one) => [one.description, one.debtor_name, one.project_name, one.due_date, one.total_cents, one.pending_cents, accountStates[one.due ?? (one.status === 'cancelled' ? 'cancelled' : 'paid')]]) }],
    };
  },
  payables: async (person, query, db) => {
    const { rows } = await every(query, (page) => getPayables(person, page, db));
    return {
      title: 'Cuentas por pagar', about: count(rows, 'cuenta', 'cuentas'), total: { label: 'Saldo', cents: rows.reduce((sum, { pending_cents }) => sum + pending_cents, 0) },
      tables: [{ name: 'Cuentas por pagar', columns: [text('Proveedor'), text('Pedido'), text('Obra'), day('Vence'), cents('Total'), cents('Saldo'), text('Estado')], rows: rows.map((one) => [one.supplier, one.order_folio, one.project_name, one.due_date, one.total_cents, one.pending_cents, accountStates[one.due ?? (one.status === 'cancelled' ? 'cancelled' : 'paid')]]) }],
    };
  },
  flow: async (person, query, db) => {
    const flow = await getFlowReport(person, query, db);
    const part = (name: string, names: Record<string, string>, some: typeof flow.spent): Table => ({ name, columns: [text('Categoría'), cents('Importe con IVA')], rows: some.map(({ category, total_cents }) => [named(names, category), total_cents]) });
    return {
      title: flowTitle(flow), about: 'Resultado por obra', total: { label: 'Flujo', cents: flow.flow_cents },
      notes: [flow.advances_cents > 0 ? `El flujo no es utilidad: incluye ${money(flow.advances_cents)} de anticipos de trabajo por hacer.` : 'El flujo no es utilidad.', ...(flow.projects.some((one) => one.estimated_profit_cents !== null) ? [profitLeavesOut] : [])],
      tables: [part('Qué se cobró', categoryNames.income, flow.collected), part('En qué se gastó', categoryNames.expense, flow.spent), {
        name: 'Resultado por obra', columns: [text('Obra'), cents('Contrato sin IVA'), cents('Costo'), cents('Utilidad'), number('Margen %')],
        rows: flow.projects.map((one) => [one.name, one.contract_cents, one.cost_cents, one.estimated_profit_cents, one.margin === null ? null : Number((Number(one.margin) * 100).toFixed(1))]),
      }],
    };
  },
  client_balances: async (person, _none, db) => {
    const { data } = await getClientsReport(person, db);
    return {
      title: 'Saldos por cliente', about: count(data, 'cliente', 'clientes'), total: { label: 'Por cobrar', cents: data.reduce((sum, { pending_cents }) => sum + pending_cents, 0) },
      tables: [{ name: 'Saldos por cliente con IVA', columns: [text('Cliente'), number('Obras'), cents('Contratado'), cents('Cobrado'), cents('ISR retenido'), cents('Por cobrar')], rows: data.map((one) => [one.name, one.projects, one.contract_cents, one.collected_cents, one.withheld_cents, one.pending_cents]) }],
    };
  },
  payroll: async (person, query, db) => {
    const { starts_on, ends_on, status, employees } = await getPeriod(person, query.get('period_id') ?? '', db);
    const incomplete = employees.filter(({ missing_days }) => missing_days.length > 0);
    const hasHolidays = employees.some(({ holidays }) => holidays);
    const stateOf = (one: (typeof employees)[number]) => (one.missing_days.length ? 'Incompleta' : one.paid_at ? 'Pagada' : one.signed_at ? 'Firmada' : status === 'cancelled' ? 'Cancelada' : 'Por firmar');
    return {
      title: 'Prenómina', about: `Del ${formatDay(starts_on)} al ${formatDay(ends_on)}`, total: { label: 'A pagar', cents: employees.reduce((sum, { pay, missing_days }) => sum + (missing_days.length ? 0 : (pay?.net_cents ?? 0)), 0) },
      notes: [...(incomplete.length ? [`Faltan días sin lista: ${incomplete.map(({ name }) => name).join(', ')}.`] : []), beforeTaxes],
      // An incomplete one has no amount to pay yet: a figure there would be taken as good.
      tables: [{ name: 'Prenómina', columns: [text('Nombre'), number('Días'), number('Medios'), number('H. extra'), cents('Adelantos'), cents('A pagar'), text('Estado'), ...(hasHolidays ? [number('Festivos'), number('Festivos trabajados')] : [])], rows: employees.map((one) => [...(one.pay && !one.missing_days.length ? [one.name, one.pay.full_days, one.pay.half_days, Number(one.pay.overtime_hours), one.pay.deductions_cents, one.pay.net_cents, stateOf(one)] : [one.name, null, null, null, null, null, stateOf(one)]), ...(hasHolidays ? [one.missing_days.length ? null : Number(one.holidays?.unworked ?? 0), one.missing_days.length ? null : Number(one.holidays?.worked ?? 0)] : [])]) }],
    };
  },
  simulations: async (person, query, db) => {
    const { data: rows, winner } = await compareSimulations(person, query.get('ids'), db);
    // Rounded as the screen does.
    const percent = (basisPoints: number) => Math.round(basisPoints / 10) / 10;
    return {
      title: 'Comparación de simulaciones', about: count(rows, 'simulación', 'simulaciones'), tag: 'Uso interno',
      notes: ['El margen es sobre venta. Los precios no incluyen IVA.', ...(winner ? [`${winner.best.name} deja más margen: ${winner.points.toFixed(1)} puntos más que la siguiente.`] : [])],
      tables: [{ name: 'Simulaciones', columns: [text('Simulación'), cents('Costo'), cents('Precio'), cents('Ganas'), number('Margen %'), number('Meta %')], rows: rows.map((one) => [one.name, one.cost_cents, one.price_cents, one.price_cents - one.cost_cents, percent(one.margin_bp), percent(Number(one.target_margin) * 10_000)]) }],
    };
  },
} satisfies Record<string, Read>;

/** The filters of each list. Another one is refused: a complete file would pass for the filtered one. */
const accepted: Record<keyof typeof lists, string[]> = { clients: ['archived', 'q', 'balance', 'projects', 'order'], receivables: ['project_id', 'view', 'q'], payables: ['project_id', 'supplier_id', 'view', 'q'], flow: ['from', 'to', 'project_id'], client_balances: [], payroll: ['period_id'], simulations: ['ids'] };
const input = z.strictObject({
  type: z.enum(Object.keys(lists) as [keyof typeof lists], 'Elige una lista.'),
  format: z.enum(['xlsx', 'csv', 'pdf'], 'Elige Excel, PDF o CSV.'),
  filters: z.record(z.string().max(50), z.string().max(800)).default({}),
}).refine(({ type, filters }) => Object.keys(filters).every((name) => accepted[type].includes(name)), { path: ['filters'], message: 'Esta lista no tiene ese filtro.' });
type Asked = Pick<z.infer<typeof input>, 'type' | 'filters'>;
const readList = ({ type, filters }: Asked, person: AuthContext, db: Database) => lists[type](person, new URLSearchParams(filters), db);

const shown = (cell: Cell, kind: Column['kind']) => (cell === null ? '' : kind === 'money' ? money(Number(cell)) : kind === 'date' ? formatDay(String(cell)) : String(cell));
async function reportOf({ title, about, tag, tables, notes = [], total }: List, organizationId: string, db: Database): Promise<Report> {
  const { company, today } = await withOrganization(db, organizationId, (tx) => reportCompany(tx, organizationId));
  const sections = tables.map(({ name, columns, rows }) => ({ ...(tables.length > 1 && { title: name }), columns: columns.map((one) => one.title), left: columns.map(({ kind }) => kind === 'text'), rows: rows.map((row) => row.map((cell, i) => shown(cell, columns[i]!.kind))) }));
  return { company, date: today, title, about, ...(tag && { tag }), sections, notes, ...(total && { total }) };
}
/** The name says what is inside: when the data changes, it is another file. */
const keyOf = (organizationId: string, report: Report) => `exports/${organizationId}/${createHash('sha256').update(JSON.stringify([layout, report])).digest('hex')}`;

export type Exported = { name: string; type: string; bytes: Uint8Array<ArrayBuffer> } | { url: string | undefined };
/** A list as a file. Excel and CSV come in the answer; the server draws the PDF apart, and it has no address until it is ready. */
export async function exportList(person: AuthContext, asked: unknown, { db, storage } = fileServices()): Promise<Exported> {
  const { format, ...what } = readFields(input, asked, 'Revisa qué quieres exportar.');
  const { organizationId } = person;
  const list = await readList(what, person, db);
  const name = `${list.title}.${format}`;
  if (format === 'csv') return { name, type: 'text/csv; charset=utf-8', bytes: writeCsv(list.tables) };
  if (format === 'xlsx') return { name, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: writeExcel(list.tables) };
  const key = keyOf(organizationId, await reportOf(list, organizationId, db));
  if (await storage.has(key)) return { url: await storage.downloadLink(key, 'application/pdf', name) };
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'export.pdf', { organizationId, person, ask: what }, key));
  return { url: undefined };
}

/** Reads the list again, as the person who asked for it saw it. */
export async function makeExport({ organizationId, person, ask }: Tasks['export.pdf'], { db, storage } = fileServices()): Promise<void> {
  const report = await reportOf(await readList(ask as Asked, person as AuthContext, db), organizationId, db);
  await storage.write(keyOf(organizationId, report), await drawReport(report, await readLogo(report.company, storage)), 'application/pdf');
}
