import { sql } from 'drizzle-orm';
import type { Role } from '@/core/shared/permissions';
import type { Database } from './client';
import type { Transaction } from './tenant';

export type OrganizationFields = {
  name: string;
  tax_regime: string | null;
  rfc: string | null;
  address: string | null;
  phone: string | null;
  document_header_text: string | null;
  document_footer_text: string | null;
  document_primary_color: string;
  tax_rate: string;
  quote_validity_days: number;
  progress_gap_alert: string;
  auto_approve_limit_cents: number;
  manager_approve_limit_cents: number;
};
export type Organization = OrganizationFields & { logo_file_id: string | null; version: number };
const weekDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type WorkWeekFields = Record<`${(typeof weekDays)[number]}_hours`, string> & {
  /** Nothing while the company has not answered. */
  wage_includes_rest: boolean | null;
  wage_zone: 'general' | 'border';
};
export type WorkWeek = WorkWeekFields & { version: number };
type Row = Organization & Record<'auto_approve_limit_cents' | 'manager_approve_limit_cents', string>;

/** In whose zone each day of the company begins. */
export const companyZone = async (tx: Transaction, id: string): Promise<string> =>
  (await tx.execute<{ timezone: string }>(sql`select timezone from organizations where id = ${id}`)).rows[0]!.timezone;

/** This table has no row security: the sign-in looks up the company here. Every query needs its id. */
export async function findOrganization(tx: Transaction, id: string, lock = false): Promise<Organization> {
  const { rows } = await tx.execute<Row>(sql`
    select name, tax_regime, rfc, address, phone, document_header_text, document_footer_text, document_primary_color,
      trim_scale(tax_rate)::text as tax_rate, quote_validity_days, trim_scale(progress_gap_alert)::text as progress_gap_alert,
      auto_approve_limit_cents, manager_approve_limit_cents, logo_file_id, version
    from organizations where id = ${id} ${lock ? sql`for update` : sql``}`);
  const row = rows[0]!;
  return { ...row, auto_approve_limit_cents: Number(row.auto_approve_limit_cents), manager_approve_limit_cents: Number(row.manager_approve_limit_cents) };
}

/** How the company works. It shares the version with its other data. */
export async function findWorkWeek(tx: Transaction, id: string, lock = false): Promise<WorkWeek> {
  const hours = sql.join(weekDays.map((day) => sql.raw(`trim_scale(${day}_hours)::text as ${day}_hours`)), sql`, `);
  const { rows } = await tx.execute<WorkWeek>(sql`
    select ${hours}, wage_includes_rest, wage_zone, version from organizations where id = ${id} ${lock ? sql`for update` : sql``}`);
  return rows[0]!;
}

export async function updateOrganization(tx: Transaction, id: string, fields: OrganizationFields | WorkWeekFields): Promise<void> {
  const columns = sql.join(Object.entries(fields).map(([name, value]) => sql`${sql.identifier(name)} = ${value}`), sql`, `);
  await tx.execute(sql`update organizations set ${columns} where id = ${id}`);
}

/** Every company, for the work that the system does by itself. The table has no row security. */
export async function organizationIds(db: Database): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`select id from organizations order by id`);
  return rows.map(({ id }) => id);
}

export async function setLogo(tx: Transaction, id: string, fileId: string | null): Promise<void> {
  await tx.execute(sql`update organizations set logo_file_id = ${fileId} where id = ${id}`);
}

/** The current role of a person of the company, or nothing if they left. */
export async function roleOf(tx: Transaction, userId: string): Promise<Role | undefined> {
  const { rows } = await tx.execute<{ role: Role }>(sql`select role from team_members where user_id = ${userId} and status = 'active'`);
  return rows[0]?.role;
}
