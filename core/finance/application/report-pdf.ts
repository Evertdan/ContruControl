import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { fileServices } from '@/core/files/application/files';
import { authorizeProject } from '@/core/shared/permissions';
import { findProject } from '@/db/projects';
import { reportCompany, type Reach } from '@/db/reports';
import { addTaskOnce, type Tasks } from '@/db/tasks';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { money, readLogo } from '@/lib/server/pdf';
import { expenseCategories, incomeCategories } from '../domain/expense';
import { monthPeriod, type Period } from '../domain/period';
import { periodName } from '../domain/period-name';
import { drawReport, layout, type Report } from './draw-report';
import { checkPeriod, moneyReach, periodFields, readFlow } from './reports';

const input = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('flow'), ...periodFields.shape })], 'Elige un reporte.');
/** What was asked, with what the person who asked can see: the task has nobody to ask again. */
export type ReportAsk = { kind: 'flow'; period: Period | null; reach: Reach };

const nameOf = (names: Record<string, string>, category: string) => names[category] ?? 'Otros';
async function flowReport(tx: Transaction, ask: Extract<ReportAsk, { kind: 'flow' }>, today: string): Promise<Omit<Report, 'company' | 'date'>> {
  const flow = await readFlow(tx, ask.period ?? monthPeriod(today), ask.reach);
  const share = (cents: number, of: number) => `${Math.round((cents / of) * 100)} %`;
  const section = (title: string, names: Record<string, string>, some: typeof flow.spent, of: number) => (some.length ? [{ title, columns: ['Categoría', 'Importe', 'Parte'], rows: some.map(({ category, total_cents }) => [nameOf(names, category), money(total_cents), share(total_cents, of)]) }] : []);
  return {
    title: `Flujo ${periodName(flow)}`, about: ask.reach.project_id ? (await findProject(tx, ask.reach.project_id)).name : 'Todas las obras',
    sections: [
      { columns: ['Concepto', 'Importe con IVA'], rows: [['Cobrado', money(flow.cash_in_cents)], ['Gastado', money(0 - flow.cash_out_cents)]] },
      ...section('Qué se cobró', incomeCategories, flow.collected, flow.cash_in_cents), ...section('En qué se gastó', expenseCategories, flow.spent, flow.cash_out_cents),
    ],
    notes: [flow.advances_cents > 0 ? `El flujo no es utilidad: incluye ${money(flow.advances_cents)} de anticipos de trabajo por hacer.` : 'El flujo no es utilidad.'],
    total: { label: 'Flujo', cents: flow.flow_cents },
  };
}

async function build(tx: Transaction, organizationId: string, ask: ReportAsk): Promise<Report> {
  const { company, today } = await reportCompany(tx, organizationId);
  return { company, date: today, ...(await flowReport(tx, ask, today)) };
}

/** The name says what is inside: when the data changes, it is another file. */
const keyOf = (organizationId: string, report: Report) => `reports/${organizationId}/${createHash('sha256').update(JSON.stringify([layout, report])).digest('hex')}`;

function readAsk(person: AuthContext, asked: unknown): ReportAsk {
  const { kind, project_id, ...dates } = readFields(input, asked, 'Revisa los datos del reporte.');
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
  const report = await withOrganization(db, organizationId, (tx) => build(tx, organizationId, ask as ReportAsk));
  await storage.write(keyOf(organizationId, report), await drawReport(report, await readLogo(report.company, storage)), 'application/pdf');
}
