import { clientName } from '@/db/clients';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { formatDay } from '@/core/shared/dates';
import { AppError } from '@/core/shared/errors';
import { profitLeavesOut } from '@/core/shared/legends';
import { authorizeProject, permissions } from '@/core/shared/permissions';
import { findFile } from '@/db/files';
import { projectMoney } from '@/db/finance';
import { listPhotos } from '@/db/photos';
import { progressOf } from '@/db/progress';
import { findProject, hasExemptProject } from '@/db/projects';
import { categoryStates, clientBalances, hasMore, incomeOfClient, printedProjects, projectResults, reportCompany, type Reach } from '@/db/reports';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { money, readLogo, readPhotos } from '@/lib/server/pdf';
import { expenseCategories, incomeCategories } from '../domain/expense';
import { monthPeriod, type Period } from '../domain/period';
import { periodName } from '../domain/period-name';
import { estimatedProfit } from '../domain/profit';
import { owedOf } from './project-summary';
import { drawReport, layout, type Report, type Section } from './draw-report';
import { checkPeriod, moneyReach, periodFields, readFlow } from './reports';

const note = z.string().trim().max(1000, 'La nota admite hasta 1,000 letras.').default('');
const input = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('flow'), ...periodFields.shape }),
  z.strictObject({ kind: z.literal('project'), project_id: z.uuid().toLowerCase(), note, with_collected: z.boolean().default(false), with_costs: z.boolean().default(false) }),
  z.strictObject({ kind: z.literal('client'), client_id: z.uuid().toLowerCase(), note }),
], 'Elige un reporte.');
/** What was asked, with what the person who asked can see: the task has nobody to ask again. */
export type ReportAsk =
  | { kind: 'flow'; period: Period | null; reach: Reach }
  | { kind: 'project'; project_id: string; note: string; with_collected: boolean; with_costs: boolean; with_photos: boolean }
  | { kind: 'client'; client_id: string; note: string; reach: Reach };
type Content = Omit<Report, 'company' | 'date'>;

const ownMoney = 'Lo que cobras de esta obra es exento de IVA.';
const nameOf = (names: Record<string, string>, category: string) => names[category] ?? 'Otros';
async function flowReport(tx: Transaction, ask: Extract<ReportAsk, { kind: 'flow' }>, today: string): Promise<Content> {
  const flow = await readFlow(tx, ask.period ?? monthPeriod(today), ask.reach);
  const project = ask.reach.project_id ? await findProject(tx, ask.reach.project_id) : undefined;
  const isExempt = project?.tax_kind === 'exempt';
  const share = (cents: number, of: number) => `${Math.round((cents / of) * 100)} %`;
  const section = (title: string, names: Record<string, string>, some: typeof flow.spent, of: number) => (some.length ? [{ title, columns: ['Categoría', 'Importe', 'Parte'], rows: some.map(({ category, total_cents }) => [nameOf(names, category), money(total_cents), share(total_cents, of)]) }] : []);
  return {
    title: `Flujo ${periodName(flow)}`, about: project?.name ?? 'Todas las obras',
    sections: [
      { columns: ['Concepto', isExempt ? 'Importe' : 'Importe con IVA'], rows: [['Cobrado', money(flow.cash_in_cents)], ['Gastado', money(0 - flow.cash_out_cents)]] },
      ...section('Qué se cobró', incomeCategories, flow.collected, flow.cash_in_cents), ...section('En qué se gastó', expenseCategories, flow.spent, flow.cash_out_cents),
    ],
    notes: [flow.advances_cents > 0 ? `El flujo no es utilidad: incluye ${money(flow.advances_cents)} de anticipos de trabajo por hacer.` : 'El flujo no es utilidad.', ...(isExempt ? [ownMoney] : [])],
    total: { label: 'Flujo', cents: flow.flow_cents },
  };
}

const states = { done: 'Terminada', started: 'En proceso', waiting: 'Por iniciar' };
const rate = (value: string | number) => `${Math.floor(Math.round(Number(value) * 1e6) / 1e4)} %`; // down, so it never says that something is finished before it is
/** Its own line, only when there is some: what was collected and what is owed do not add up to the contract without it. */
const withheldRow = (cents: number) => (cents > 0 ? [['ISR retenido', money(cents)]] : []);
/** How a project goes. The money and the costs only go in if they were asked for. */
async function projectReport(tx: Transaction, { project_id, note, with_collected, with_costs, with_photos }: Extract<ReportAsk, { kind: 'project' }>): Promise<Content> {
  const project = await findProject(tx, project_id);
  const isExempt = project.tax_kind === 'exempt';
  const { physical_progress } = (await progressOf(tx, [project_id])).get(project_id)!;
  const parts = await categoryStates(tx, project_id);
  const bars = physical_progress === null ? [] : [{ text: `Avance ejecutado: ${rate(physical_progress)}`, value: Number(physical_progress) }];
  const warnings: string[] = [];
  const sections: Section[] = parts.length ? [{ columns: ['Partida', 'Estado'], rows: parts.map(({ name, state }) => [name, states[state]]) }] : [];
  if (with_collected) {
    const own = (await printedProjects(tx, project.client_id, { project_id }))[0]!;
    sections.push({ title: isExempt ? 'Cobros · Exento de IVA' : 'Cobros con IVA', columns: ['Concepto', 'Importe'], rows: [['Contrato', money(own.contract_cents)], ['Cobrado', money(own.collected_cents)], ...withheldRow(own.withheld_cents)] });
    const share = (own.collected_cents + own.withheld_cents) / own.contract_cents;
    bars.push({ text: `Cobrado del contrato: ${rate(share)}`, value: share });
  }
  if (with_costs && project.status === 'cancelled') {
    const { cash_in_cents, cash_out_cents } = await projectMoney(tx, project_id);
    const { receivable_cents, payable_cents } = await owedOf(tx, project_id);
    sections.push({ title: isExempt ? 'Resultado' : 'Resultado con IVA', columns: ['Concepto', 'Importe'], rows: [['Cobrado', money(cash_in_cents)], ['Gastado', money(cash_out_cents)], ['Por cobrar', money(receivable_cents)], ['Por pagar', money(payable_cents)]] });
  } else if (with_costs) {
    const [result] = await projectResults(tx, { project_id }, true);
    const { contract_cents, budget_cents, spent_cents, committed_cents } = result!;
    const profit = estimatedProfit(result!);
    if (profit !== null) warnings.push(profitLeavesOut);
    sections.push({ title: 'Costos y utilidad', columns: ['Concepto', 'Importe'], rows: [['Contrato sin IVA', contract_cents], ['Presupuesto', budget_cents], ['Ejercido', spent_cents], ['Comprometido', committed_cents], ['Utilidad estimada', profit]].map(([name, cents]) => [name as string, cents === null ? 'Sin presupuesto' : money(cents as number)]) });
  }
  const photos = with_photos ? (await listPhotos(tx, { limit: 2 }, { project_id })).slice(0, 2).map(({ id }) => id) : [];
  return { title: 'Reporte de avance', about: project.name, ...(with_costs && { tag: 'Solo para uso interno' }), sections, bars, photos, notes: [isExempt && with_costs && ownMoney, ...warnings, note].filter((one) => Boolean(one)) as string[] };
}

/** What a client agreed, paid and owes. It has no costs and no profit, and there is no way to ask for them. */
async function clientReport(tx: Transaction, { client_id, note, reach }: Extract<ReportAsk, { kind: 'client' }>): Promise<Content> {
  const empty = async () => {
    // Who sees the whole company also gets the statement of a client who has nothing yet.
    const name = reach.projectIds ? undefined : await clientName(tx, client_id);
    return name === undefined ? undefined : { name, contract_cents: 0, collected_cents: 0, withheld_cents: 0, pending_cents: 0 };
  };
  const balance = (await clientBalances(tx, reach)).find(({ id }) => id === client_id) ?? (await empty());
  if (!balance) throw new AppError('NOT_FOUND', 'No encontramos este cliente.');
  const [all, income] = [await printedProjects(tx, client_id, reach), await incomeOfClient(tx, client_id, reach)];
  const sections: Section[] = [];
  const hasExempt = await hasExemptProject(tx, client_id, reach.projectIds);
  const isWithheld = all.some(({ withheld_cents }) => withheld_cents > 0);
  if (all.length) sections.push({ title: 'Obras', columns: ['Obra', 'Contratado', 'Cobrado', ...(isWithheld ? ['ISR retenido'] : [])], rows: all.map((one) => [one.name, money(one.contract_cents), money(one.collected_cents), ...(isWithheld ? [money(one.withheld_cents)] : [])]) });
  if (income.length) sections.push({ title: 'Pagos recibidos', columns: ['Concepto', 'Fecha', 'Importe'], rows: income.map((one) => [one.description, formatDay(one.occurred_on), money(one.total_cents)]) });
  sections.push({ title: 'Resumen', columns: ['Concepto', hasExempt ? 'Importe' : 'Importe con IVA'], rows: [['Contratado', money(balance.contract_cents)], ['Cobrado', money(balance.collected_cents)], ...withheldRow(balance.withheld_cents)] });
  return { title: 'Estado de cuenta', about: balance.name, sections, notes: [(await hasMore(tx, client_id, reach)) ? 'No incluye todas las obras ni cuentas de este cliente.' : '', hasExempt ? 'Las obras exentas no llevan IVA.' : '', note].filter((one) => Boolean(one)) as string[], total: { label: 'Por pagar', cents: balance.pending_cents } };
}

async function build(tx: Transaction, organizationId: string, ask: ReportAsk): Promise<Report> {
  const { company, today } = await reportCompany(tx, organizationId);
  return { company, date: today, ...(await (ask.kind === 'flow' ? flowReport(tx, ask, today) : ask.kind === 'project' ? projectReport(tx, ask) : clientReport(tx, ask))) };
}

/** The name says what is inside: when the data changes, it is another file. */
const keyOf = (organizationId: string, report: Report) => `reports/${organizationId}/${createHash('sha256').update(JSON.stringify([layout, report])).digest('hex')}`;

function readAsk(person: AuthContext, asked: unknown): ReportAsk {
  const fields = readFields(input, asked, 'Revisa los datos del reporte.');
  if (fields.kind === 'client') return { ...fields, reach: moneyReach(person) };
  if (fields.kind === 'project') {
    authorizeProject(person, 'project.read', fields.project_id);
    if (fields.with_collected) authorizeProject(person, 'income.read', fields.project_id);
    if (fields.with_costs) authorizeProject(person, 'project.read_costs', fields.project_id);
    return { ...fields, with_photos: permissions['daily_log.read'][person.role] !== undefined };
  }
  const { kind, project_id, ...dates } = fields;
  const reach = moneyReach(person, project_id);
  if (project_id) authorizeProject(person, 'income.read', project_id);
  return { kind, period: checkPeriod(dates) ?? null, reach };
}

/** The address of the report, or nothing while the server draws it. */
export async function getReport(person: AuthContext, asked: unknown, { db, storage } = fileServices()): Promise<string | undefined> {
  const { organizationId } = person;
  const ask = readAsk(person, asked);
  const report = await withOrganization(db, organizationId, (tx) => build(tx, organizationId, ask));
  const key = keyOf(organizationId, report);
  if (await storage.has(key)) return storage.downloadLink(key, 'application/pdf', `${report.title} ${report.about}.pdf`);
  await withOrganization(db, organizationId, (tx) => addTaskOnce(tx, 'report.pdf', { organizationId, ask }, key));
  return undefined;
}

/** Reads everything again. If something changed since it was asked, whoever waits asks for the new one. */
export async function makeReport({ organizationId, ask }: Tasks['report.pdf'], { db, storage } = fileServices()): Promise<void> {
  const { report, files } = await withOrganization(db, organizationId, async (tx) => {
    const built = await build(tx, organizationId, ask as ReportAsk);
    const found = [];
    for (const photo of built.photos ?? []) found.push((await findFile(tx, photo))!);
    return { report: built, files: found };
  });
  await storage.write(keyOf(organizationId, report), await drawReport(report, await readLogo(report.company, storage), await readPhotos(files, storage)), 'application/pdf');
}
