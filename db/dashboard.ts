import { sql, type SQL } from 'drizzle-orm';
import { plurals } from '@/core/shared/measure';
import { listDay } from './attendance';
import { committed, isCommitted } from './orders';
import { collectedOfContract, outOfStep, progressText } from './progress';
import type { Transaction } from './tenant';
import { ownSources } from './transactions';

/** `projectIds` limits it to those projects, and `projectId`, to one of them. */
export type Reach = { projectIds?: string[]; projectId?: string };
const within = (column: SQL, { projectIds, projectId }: Reach) => sql`${projectIds ? sql`and ${column} = any(${sql.param(projectIds)}::uuid[])` : sql``} ${projectId ? sql`and ${column} = ${projectId}` : sql``}`;

export type ActiveProject = { id: string; name: string; client_name: string };
/** The three with the latest activity, and how many there are. */
export async function activeProjects(tx: Transaction, reach: Reach): Promise<{ count: number; latest: ActiveProject[] }> {
  const { rows } = await tx.execute<ActiveProject & { count: number }>(sql`
    select p.id, p.name, c.name as client_name, (count(*) over ())::int as count from projects p join clients c on c.id = p.client_id
    where p.status = 'active' ${within(sql`p.id`, reach)} order by (select max(created_at) from audit_log a where a.project_id = p.id) desc nulls last, p.created_at desc, p.id limit 3`);
  return { count: rows[0]?.count ?? 0, latest: rows.map(({ id, name, client_name }) => ({ id, name, client_name })) };
}

/** What was collected of the contract of each project, to compare them. */
export async function collected(tx: Transaction, projectIds: string[]): Promise<Map<string, number>> {
  const { rows } = await tx.execute<{ id: string; total: number }>(sql`select p.id, ${collectedOfContract(sql`p.id`)}::float8 as total from projects p where p.id = any(${sql.param(projectIds)}::uuid[])`);
  return new Map(rows.map(({ id, total }) => [id, total]));
}

/** The workers of the company, or of some projects. */
export async function countWorkers(tx: Transaction, reach: Reach): Promise<{ site: number; office: number }> {
  const inProject = reach.projectIds || reach.projectId ? sql`and exists (select 1 from employee_projects a where a.employee_id = e.id and a.removed_at is null ${within(sql`a.project_id`, reach)})` : sql``;
  const { rows } = await tx.execute<{ site: number; office: number }>(sql`select (count(*) filter (where kind = 'site'))::int as site, (count(*) filter (where kind = 'office'))::int as office from employees e where status <> 'terminated' ${inProject}`);
  return rows[0]!;
}

/** The receipts of closed periods that nobody paid yet. */
export async function payrollToPay(tx: Transaction, reach: Reach): Promise<number> {
  const { rows } = await tx.execute<{ total: number }>(sql`
    select coalesce(sum(i.net_cents), 0)::float8 as total from payroll_items i join payroll_periods r on r.id = i.period_id where r.status = 'closed' and i.paid_at is null ${within(sql`r.project_id`, reach)}`);
  return rows[0]!.total;
}

export type Equipment = Record<'available' | 'in_use' | 'in_transit' | 'rented' | 'in_repair', number>;
export async function countEquipment(tx: Transaction, projectId?: string): Promise<Equipment> {
  const { rows } = await tx.execute<{ status: string; count: number }>(sql`select status, count(*)::int as count from assets where status <> 'retired' ${projectId ? sql`and location_id in (select id from inventory_locations where project_id = ${projectId})` : sql``} group by status`);
  return { available: 0, in_use: 0, in_transit: 0, rented: 0, in_repair: 0, ...Object.fromEntries(rows.map(({ status, count }) => [status, count])) };
}

export type Attention = {
  kind: 'receivable' | 'budget' | 'attendance' | 'approval' | 'order' | 'correction' | 'stock' | 'low' | 'failure' | 'maintenance' | 'progress'; severity: 'critical' | 'warning' | 'info';
  /** Of the receivable, budget line, project, expense, purchase order, material or equipment. */
  id: string; project_id: string | null; project_name: string | null; title: string; amount_cents: number | null; date: string | null;
};
/** Each kind has the projects that this person reaches in it; one that is missing is not for the role. */
export type Watched = Partial<Record<Attention['kind'], Reach>> & { organizationId: string; userId: string; isAdmin: boolean };

const placeOfStock = (id: SQL) => sql`join inventory_locations l on l.id = ${id} left join projects p on p.id = l.project_id`;
/** The warehouses belong to nobody in particular, unless only one project is asked. */
const inPlaces = ({ projectIds, projectId }: Reach) => sql`${projectIds ? sql`and (l.project_id is null or l.project_id = any(${sql.param(projectIds)}::uuid[]))` : sql``} ${projectId ? sql`and l.project_id = ${projectId}` : sql``}`;

/** The unit of the material `m` as `measure` writes it beside that quantity. */
const unitOf = (quantity: SQL) => sql`case when abs(${quantity}) = 1 then m.unit else coalesce(${JSON.stringify(plurals)}::jsonb ->> m.unit, m.unit) end`;

/** What cannot wait, the most serious first, with the rules of «Avisos» in docs/08-estados-y-flujos.md. */
export async function needsAttention(tx: Transaction, { organizationId, userId, isAdmin, ...watched }: Watched, limit: number | null = 10): Promise<{ count: number; items: Attention[] }> {
  const { receivable, budget, attendance, approval, order, correction, stock, low, failure, maintenance, progress } = watched;
  const parts = [
    receivable && sql`select 'receivable', case when r.due_date < today + 3 then 'critical' else 'warning' end, r.id, r.project_id, r.debtor_name, r.total_cents - r.paid_cents, r.due_date
      from receivables r, company where r.status in ('open', 'partial') and r.due_date < today + 7 ${within(sql`r.project_id`, receivable)}`,
    budget && sql`select 'budget', 'critical', b.id, b.project_id, b.name, s.spent + s.ordered - s.planned, null::date
      from budget_categories b join projects p on p.id = b.project_id cross join lateral (select
        b.adjustment_cents + (select coalesce(sum(total_cost_cents), 0) from budget_items i where i.budget_category_id = b.id) as planned,
        (select coalesce(sum(amount_cents), 0) from cost_entries c where c.budget_category_id = b.id) as spent,
        (select coalesce(sum(${committed}), 0) from purchase_order_items i join purchase_orders o on o.id = i.order_id
          where i.budget_category_id = b.id and ${isCommitted}) as ordered) s
      where p.status = 'active' and s.spent + s.ordered > s.planned ${within(sql`b.project_id`, budget)}`,
    // From 10:00, Monday to Saturday, and only where there is somebody to list.
    attendance && sql`select 'attendance', 'critical', p.id, p.id, p.name, null::bigint, today
      from projects p, company where p.status = 'active' and extract(isodow from today) < 7 and extract(hour from local) >= 10 and exists (select 1 from employee_projects a where a.project_id = p.id and a.removed_at is null)
        and not exists (select 1 from attendance t where t.project_id = p.id and t.work_date = today) ${within(sql`p.id`, attendance)}`,
    approval && sql`select 'approval', 'warning', t.id, t.project_id, t.description, t.total_cents, t.occurred_on
      from transactions t where t.type = 'expense' and t.status = 'pending' ${isAdmin ? sql`` : sql`and t.required_approver = 'manager' and t.created_by <> ${userId}`} ${within(sql`t.project_id`, approval)}`,
    order && sql`select 'order', 'warning', o.id, o.project_id, concat_ws(' · ', o.folio, s.name), o.total_cents, o.submitted_on
      from purchase_orders o join suppliers s on s.id = o.supplier_id where o.status = 'pending_approval' ${isAdmin ? sql`` : sql`and o.required_approver = 'manager' and ${userId} not in (o.created_by, o.submitted_by)`} ${within(sql`o.project_id`, order)}`,
    // One that nobody corrected in a month is no longer news.
    correction && sql`select 'correction', 'warning', t.id, t.project_id, t.description, t.total_cents, t.occurred_on
      from transactions t where t.type = 'expense' and t.status = 'rejected' and t.created_by = ${userId} and t.updated_at > now() - interval '30 days'
        ${correction.projectIds ? sql`and (t.project_id is null or t.project_id = any(${sql.param(correction.projectIds)}::uuid[]))` : sql``} ${correction.projectId ? sql`and t.project_id = ${correction.projectId}` : sql``}`,
    // Something was used or moved without saying where it came from.
    stock && sql`select 'stock', 'warning', m.id, null::uuid, m.name || ' · ' || string_agg(trim_scale(s.quantity) || ' ' || ${unitOf(sql`s.quantity`)} || ' en ' || coalesce(p.name, l.name), ', ' order by l.kind, l.name, l.id), null::bigint, null::date
      from material_stock s join materials m on m.id = s.material_id ${placeOfStock(sql`s.location_id`)} where s.quantity < 0 ${inPlaces(stock)} group by m.id`,
    // Nobody orders for a stopped project, nor a material that is not used any more.
    low && sql`select 'low', 'warning', m.id, null::uuid, m.name || ' · ' || string_agg('quedan ' || trim_scale(coalesce(s.quantity, 0)) || ' ' || ${unitOf(sql`coalesce(s.quantity, 0)`)} || ' en ' || coalesce(p.name, l.name) || ' (mínimo ' || trim_scale(n.minimum_quantity) || ')', ', ' order by l.kind, l.name, l.id), null::bigint, null::date
      from material_minimums n join materials m on m.id = n.material_id and m.archived_at is null left join material_stock s on s.material_id = n.material_id and s.location_id = n.location_id ${placeOfStock(sql`n.location_id`)}
      where coalesce(s.quantity, 0) <= n.minimum_quantity and l.archived_at is null and (p.id is null or p.status = 'active') ${inPlaces(low)} group by m.id`,
    failure && sql`select 'failure', 'critical', e.id, e.project_id, e.name || ' · ' || string_agg(f.description, ', ' order by f.created_at, f.id), null::bigint, min(f.occurred_on)
      from equipment e join equipment_events f on f.equipment_id = e.id and f.type = 'failure' and f.severity = 'critical' and f.resolved_at is null where e.archived_at is null ${within(sql`e.project_id`, failure)} group by e.id`,
    // One that is already being serviced, or that nobody uses, does not ask for it.
    maintenance && sql`select 'maintenance', 'info', e.id, e.project_id, e.name || ' · marca ' || trim_scale(e.meter_value) || case e.meter_unit when 'km' then ' km' else ' horas' end || ' y le toca a ' || trim_scale(e.last_maintenance_meter + e.maintenance_interval), null::bigint, null::date
      from equipment e where e.archived_at is null and e.status not in ('maintenance', 'inactive') and e.maintenance_interval > 0 and e.meter_value >= e.last_maintenance_meter + e.maintenance_interval ${within(sql`e.project_id`, maintenance)}`,
    progress && sql`select 'progress', 'warning', p.id, p.id, ${progressText(sql`p`)}, null::bigint, null::date
      from projects p where ${outOfStep(sql`p`)} ${within(sql`p.id`, progress)}`,
  ].filter((part) => part !== undefined);
  if (parts.length === 0) return { count: 0, items: [] };
  const { rows } = await tx.execute<Attention & { count: number }>(sql`
    with company as (select now() at time zone timezone as local, (now() at time zone timezone)::date as today from organizations where id = ${organizationId})
    select a.kind, a.severity, a.id, a.project_id, p.name as project_name, a.title, a.amount_cents::float8 as amount_cents, a.date::text as date, (count(*) over ())::int as count
    from (${sql.join(parts, sql` union all `)}) as a (kind, severity, id, project_id, title, amount_cents, date) left join projects p on p.id = a.project_id
    order by array_position(array['critical', 'warning', 'info'], a.severity), a.date nulls first, a.kind, a.id limit ${limit}`);
  return { count: rows[0]?.count ?? 0, items: rows.map(({ count: _, ...one }) => one) };
}

export type SiteDay = { id: string; name: string; expected: number; present: number; /** Null until the list is taken. */ absent: string[] | null; /** Who did not work because of a holiday, if there is anybody. */ on_holiday?: number; log: { id: string; status: 'draft' | 'closed' } | null };
/** How the day goes in each active project of who takes the lists. */
export async function siteDays(tx: Transaction, today: string, reach: Reach): Promise<SiteDay[]> {
  const { rows } = await tx.execute<Pick<SiteDay, 'id' | 'name' | 'log'>>(sql`
    select p.id, p.name, (select json_build_object('id', l.id, 'status', l.status) from daily_logs l where l.project_id = p.id and l.log_date = ${today} and l.type = 'daily' order by l.created_at limit 1) as log
    from projects p where p.status = 'active' ${within(sql`p.id`, reach)} order by lower(p.name), p.id`);
  const days: SiteDay[] = [];
  for (const { id, name, log } of rows) {
    const list = await listDay(tx, { projectId: id, date: today });
    const saved = list.filter((one) => one.saved);
    const [off, present] = [saved.filter((one) => one.saved!.day_fraction === '0'), saved.filter((one) => one.saved!.day_fraction !== '0').length];
    const absent = off.filter((one) => !one.saved!.is_holiday).map((one) => one.name);
    const on_holiday = off.length - absent.length;
    days.push({ id, name, expected: list.length, present, absent: saved.length > 0 ? absent : null, ...(on_holiday > 0 && { on_holiday }), log });
  }
  return days;
}

export type OwnExpense = { id: string; project_id: string | null; description: string; total_cents: number; status: string; occurred_on: string };
/** The last three that this person captured, in their projects. */
export async function ownExpenses(tx: Transaction, userId: string, { projectIds, projectId }: Reach): Promise<OwnExpense[]> {
  const { rows } = await tx.execute<OwnExpense>(sql`
    select id, project_id, description, total_cents::float8 as total_cents, status, occurred_on::text as occurred_on from transactions
    where type = 'expense' and source_type = any(${sql.param(ownSources)}) and created_by = ${userId} ${projectIds ? sql`and (project_id is null or project_id = any(${sql.param(projectIds)}::uuid[]))` : sql``} ${projectId ? sql`and project_id = ${projectId}` : sql``}
    order by created_at desc, id desc limit 3`);
  return rows;
}
