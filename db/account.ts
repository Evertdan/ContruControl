import { type SQL, sql } from 'drizzle-orm';
import type { Column, Table } from '@/lib/server/spreadsheet';
import type { Database } from './client';
import type { Transaction } from './tenant';

/** What a company takes with it, with the name of each file. A test fails if a new table is in neither list. */
export const exported = {
  organizations: 'Empresa', team_members: 'Equipo', subscriptions: 'Suscripción', subscription_consents: 'Permisos de cobro', subscription_payments: 'Pagos del plan', files: 'Archivos', file_links: 'Archivos por registro', audit_log: 'Actividad', notifications: 'Avisos',
  clients: 'Clientes', concepts: 'Conceptos', quote_templates: 'Plantillas', quote_template_items: 'Conceptos de plantillas', quotes: 'Cotizaciones', quote_items: 'Conceptos de cotizaciones', quote_share_links: 'Enlaces de cotizaciones',
  projects: 'Obras', project_members: 'Personas por obra', budget_categories: 'Partidas', budget_items: 'Conceptos de presupuesto', daily_logs: 'Bitácoras', daily_log_entries: 'Renglones de bitácora', daily_log_notes: 'Notas de bitácora',
  estimates: 'Estimaciones', estimate_items: 'Conceptos de estimaciones', estimate_signatures: 'Firmas de estimaciones', transactions: 'Gastos e ingresos', cost_entries: 'Costos por obra', receivables: 'Por cobrar', receivable_payments: 'Cobros',
  employees: 'Trabajadores', employee_projects: 'Trabajadores por obra', employee_wages: 'Sueldos por trabajador', payroll_periods: 'Periodos de raya', payroll_items: 'Recibos', payroll_item_lines: 'Renglones de recibos', payroll_item_days: 'Días de recibos', attendance: 'Asistencia', salary_advances: 'Adelantos', salary_advance_deductions: 'Descuentos de adelantos',
  materials: 'Materiales', suppliers: 'Proveedores', products: 'Productos', product_prices: 'Precios', inventory_locations: 'Bodegas y obras', purchase_orders: 'Pedidos', purchase_order_items: 'Materiales de pedidos', receptions: 'Entregas', reception_items: 'Materiales de entregas',
  payables: 'Por pagar', payable_payments: 'Pagos a proveedores', stock_movements: 'Movimientos de material', material_minimums: 'Mínimos', assets: 'Herramienta', asset_events: 'Movimientos de herramienta', asset_rentals: 'Rentas de herramienta',
  equipment: 'Equipo y vehículos', equipment_events: 'Eventos de equipo', cost_simulations: 'Simulaciones', cost_simulation_items: 'Conceptos de simulaciones',
} as const;
export type ExportedTable = keyof typeof exported;
/** How the app works inside: they repeat what the others already say. */
export const internal = ['folio_counters', 'sync_operations', 'change_log'];
/** Keys that open something, or places that mean nothing outside. */
const hidden = ['token_hash', 'invitation_hash', 'storage_key', 'thumbnail_key', 'organization_id', 'provider_customer_id', 'provider_subscription_id', 'provider_checkout_id', 'provider_checkout_url', 'checkout_consent_id', 'provider_invoice_id', 'provider_turn'];

const batch = 5_000;
/** A table whole, with its amounts in pesos. Every value is read as text, so none loses digits. */
export async function readTable(tx: Transaction, organizationId: string, name: ExportedTable): Promise<Table> {
  const { rows: found } = await tx.execute<{ name: string; type: string }>(sql`
    select column_name as name, data_type as type from information_schema.columns where table_schema = 'public' and table_name = ${name} order by ordinal_position`);
  const shown = found.filter((one) => !hidden.includes(one.name));
  const columns = shown.map(({ name: title, type }): Column => {
    if (title.endsWith('_cents')) return { title: title.slice(0, -'_cents'.length), kind: 'money' };
    return { title, kind: ['integer', 'bigint', 'numeric'].includes(type) ? 'number' : 'text' };
  });
  const values = sql.join(shown.map((one) => sql`${sql.identifier(one.name)}::text`), sql`, `);
  // The table of companies has no row security: its id is what limits it.
  const own = name === 'organizations' ? sql`id = ${organizationId}` : sql`organization_id = ${organizationId}`;
  const rows: Table['rows'] = [];
  for (let after: string | undefined; ; ) {
    const { rows: page } = await tx.execute<{ id: string; cells: (string | null)[] }>(sql`
      select id, array[${values}] as cells from ${sql.identifier(name)} where ${own} ${after ? sql`and id > ${after}` : sql``} order by id limit ${batch}`);
    for (const { cells } of page) rows.push(cells);
    if (page.length < batch) return { name: exported[name], columns, rows };
    after = page.at(-1)!.id;
  }
}

export type FileToExport = { id: string; key: string; name: string; size: number };
/** The next files that fit in `maxBytes`; always one at least, whatever its size. */
export async function filesAfter(tx: Transaction, after: string | null, maxBytes: number): Promise<FileToExport[]> {
  const { rows } = await tx.execute<FileToExport>(sql`
    select id, key, name, size from (
      select id, storage_key as key, original_name as name, size_bytes::int as size, sum(size_bytes) over (order by id) - size_bytes as before
      from (select * from files where status = 'ready' ${after ? sql`and id > ${after}` : sql``} order by id limit 500) few) sized
    where before = 0 or before + size <= ${maxBytes} order by id`);
  return rows;
}

/** How the latest task of a copy ended, or null if the queue no longer keeps it. */
const taskState = sql`(select state::text from pgboss.job where name = 'account.export' and data ->> 'exportId' = audit_log.entity_id::text order by created_on desc limit 1)`;
/** How many count for the day: one that failed gave nothing. */
const recentExports = sql`count(*) filter (where created_at > now() - interval '1 day' and ${taskState} is distinct from 'failed')`;

export type AskedExport = { /** It failed less than a day ago, so it can start again. */ canRestart: boolean; isWaiting: boolean };
/** One request at a time in each company. How this one goes, if it was already made, and how many there were in a day. */
export async function lockExports(tx: Transaction, organizationId: string, id: string): Promise<{ asked: AskedExport | undefined; recent: number }> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`export:${organizationId}`}, 0))`);
  const { rows: [count] } = await tx.execute<{ recent: number }>(sql`select (${recentExports})::int as recent from audit_log where action = 'organization.export'`);
  const { rows: [asked] } = await tx.execute<AskedExport>(sql`
    select coalesce(state = 'failed' and is_recent, false) as "canRestart", coalesce(state in ('created', 'retry', 'active'), false) as "isWaiting"
    from (select ${taskState} as state, created_at > now() - interval '1 day' as is_recent from audit_log where action = 'organization.export' and entity_id = ${id}) one`);
  return { asked, recent: count!.recent };
}

export type LastExport = { id: string; requested_at: string; state: string | null };
/** The latest copy that the company asked for, whoever did, and how many there were in a day. */
export async function findLastExport(tx: Transaction): Promise<{ last: LastExport | undefined; recent: number }> {
  const { rows } = await tx.execute<LastExport & { recent: number }>(sql`
    select entity_id as id, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as requested_at, ${taskState} as state,
      (select (${recentExports})::int from audit_log where action = 'organization.export') as recent
    from audit_log where action = 'organization.export' order by created_at desc, id desc limit 1`);
  if (!rows[0]) return { last: undefined, recent: 0 };
  const { recent, ...last } = rows[0];
  return { last, recent };
}

/** Days to change one's mind. The database checks them again before it erases. */
export const closingDays = 30;
/** The moments in milliseconds: when the 30 days end, when each notice went out and the clock of now. */
export type Asked = { name: string; timezone: string; closes_at: string | null; closes: number | null; week: number | null; last: number | null; now: number; has_requester: boolean; /** Its files may be gone already. */ has_started: boolean };

const closesAt = sql`to_char((closure_requested_at + interval '30 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const millis = (moment: SQL) => sql`(extract(epoch from ${moment}) * 1000)::float8`;
/** When a notice of this closing went out to an admin who still is one. One that is closed does not count: the erasing was off, or it was cancelled. */
const sentAt = (step: 'week' | 'last') => sql`(select ${millis(sql`min(n.created_at)`)} from notifications n join team_members m on m.organization_id = n.organization_id and m.user_id = n.user_id
  where n.organization_id = organizations.id and m.role = 'admin' and m.status = 'active' and n.resolved_at is null and n.dedupe_key = 'watch:account:' || organizations.id || ':' || ${closesAt} || ':' || ${step}::text)`;
/** Whether somebody asked to close the company. `core/account/application/closing.ts` says what is left. With the clock of now: a request may have waited for its turn. */
export async function findClosing(tx: Transaction, id: string, lock = false): Promise<Asked> {
  // Apart: in one query, everything would be read before waiting for the lock.
  if (lock) await tx.execute(sql`select 1 from organizations where id = ${id} for update`);
  const { rows } = await tx.execute<Asked>(sql`
    select name, timezone, ${closesAt} as closes_at, ${millis(sql`closure_requested_at + interval '30 days'`)} as closes, ${sentAt('week')} as week, ${sentAt('last')} as last,
      ${millis(sql`clock_timestamp()`)} as now, closure_requested_by is not null as has_requester, erasure_started_at is not null as has_started
    from organizations where id = ${id}`);
  return rows[0]!;
}

/** `userId` asks for it; without one, it is taken back. */
export async function setClosing(tx: Transaction, id: string, userId: string | null): Promise<void> {
  await tx.execute(sql`update organizations set closure_requested_at = ${userId ? sql`now()` : sql`null`}, closure_requested_by = ${userId} where id = ${id}`);
}

/** From here there is no way back, whatever fails later: the database refuses to cancel it too. */
export async function startErasing(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`update organizations set erasure_started_at = coalesce(erasure_started_at, now()) where id = ${id}`);
}

/** The companies that asked to close. */
export async function closingCompanies(db: Database): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`select id from organizations where closure_requested_at is not null order by closure_requested_at`);
  return rows.map(({ id }) => id);
}
/** The companies whose 30 days ended. Whether each one can be erased is asked apart. */
export async function dueToErase(db: Database): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`select id from organizations where closure_requested_at <= now() - interval '30 days' order by closure_requested_at`);
  return rows.map(({ id }) => id);
}

/** Companies already erased whose files are still looked for. */
export async function filesToErase(db: Database): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`select id from files_to_erase() as id`);
  return rows.map(({ id }) => id);
}

/** Nothing was left. The database only takes it a day after the erasing, when nothing can still be arriving. */
export async function markFilesErased(db: Database, id: string): Promise<void> {
  await db.execute(sql`select files_erased(${id})`);
}

/** Everything of the company and its pending tasks. There is no way back. */
export async function eraseOrganization(tx: Transaction, id: string): Promise<void> {
  await tx.execute(sql`delete from pgboss.job where data ->> 'organizationId' = ${id}`);
  await tx.execute(sql`select erase_organization(${id})`);
}
