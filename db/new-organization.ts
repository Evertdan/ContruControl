import { sql } from 'drizzle-orm';
import type { Transaction } from './tenant';

export type NewOrganization = { id: string; name: string; rfc: string | null; tax_regime: string | null; company_type: string; address: string | null };

/** Answers whether it is new: the same id may be of another company. */
export async function insertOrganization(tx: Transaction, { id, name, rfc, tax_regime, company_type, address }: NewOrganization): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`insert into organizations (id, name, rfc, tax_regime, company_type, address) values (${id}, ${name}, ${rfc}, ${tax_regime}, ${company_type}, ${address}) on conflict (id) do nothing`);
  return rowCount === 1;
}

export async function savedOrganization(tx: Transaction, { id, name, rfc, tax_regime, company_type, address }: NewOrganization): Promise<{ name: string; version: number; is_same: boolean }> {
  const { rows } = await tx.execute<{ name: string; version: number; is_same: boolean }>(sql`
    select name, version, (name = ${name} and company_type = ${company_type} and rfc is not distinct from ${rfc}::text and tax_regime is not distinct from ${tax_regime}::text and address is not distinct from ${address}::text) as is_same from organizations where id = ${id}`);
  return rows[0]!;
}

/** Before giving a person a place: who erases their last company waits, and sees it. False when their account is already gone. */
export async function holdPerson(tx: Transaction, userId: string): Promise<boolean> {
  return (await tx.execute(sql`select 1 from auth_users where id = ${userId} for key share`)).rows.length === 1;
}

/** The first member is who creates the company, with the verified email of their account. Answers whether they still have one. */
export async function addAdmin(tx: Transaction, organizationId: string, userId: string): Promise<boolean> {
  if (!(await holdPerson(tx, userId))) return false;
  await tx.execute(sql`
    insert into team_members (id, organization_id, created_by, user_id, email, name, role, status, accepted_at)
    select gen_random_uuid(), ${organizationId}, id, id, email, name, 'admin', 'active', now() from auth_users where id = ${userId}`);
  return true;
}

/** From now on this session works in that company. Answers whether the person belongs to it. */
export async function enterOrganization(tx: Transaction, sessionId: string, organizationId: string): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`
    update auth_sessions s set active_organization_id = ${organizationId}
    where s.id = ${sessionId} and exists (select 1 from team_members m where m.organization_id = ${organizationId} and m.user_id = s.user_id and m.status = 'active')`);
  return rowCount === 1;
}
