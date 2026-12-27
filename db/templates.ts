import { sql } from 'drizzle-orm';
import type { TemplateRule } from '@/core/shared/money';
import type { Page } from '@/lib/server/page';
import type { ConceptFields } from './concepts';
import type { Kind, Saved } from './records';
import type { Transaction } from './tenant';

export type TemplateFields = { name: string; description: string | null };
export type TemplateItem = TemplateRule & { concept_id: string };

export const templates: Kind<TemplateFields> = {
  table: 'quote_templates',
  entityType: 'quote_template',
  action: 'concept.write',
  fields: ['name', 'description'],
  columns: sql.raw('id, name, description, version, archived_at'),
  messages: { missing: 'No encontramos esta plantilla.', duplicate: 'Esa plantilla ya existe con otros datos.', changed: 'Alguien cambió esta plantilla. Revisa los datos actuales.' },
};

/** With the current name and cost of each concept. */
export async function templateItems(tx: Transaction, templateId: string): Promise<(TemplateItem & ConceptFields)[]> {
  const { rows } = await tx.execute<TemplateItem & ConceptFields>(sql`
    select i.concept_id, trim_scale(i.fixed_quantity)::text as fixed_quantity, trim_scale(i.per_m2)::text as per_m2, trim_scale(i.per_level)::text as per_level,
      c.name, c.category, c.unit, c.cost_cents::float8 as cost_cents
    from quote_template_items i join concepts c on c.id = i.concept_id where i.template_id = ${templateId} order by i.position`);
  return rows;
}

export async function replaceTemplateItems(tx: Transaction, organizationId: string, userId: string, templateId: string, items: TemplateItem[]): Promise<void> {
  await tx.execute(sql`delete from quote_template_items where template_id = ${templateId}`);
  await tx.execute(sql`
    insert into quote_template_items (id, organization_id, created_by, template_id, concept_id, fixed_quantity, per_m2, per_level, position)
    select gen_random_uuid(), ${organizationId}, ${userId}, ${templateId}, (item->>'concept_id')::uuid, (item->>'fixed_quantity')::numeric, (item->>'per_m2')::numeric, (item->>'per_level')::numeric, position
    from jsonb_array_elements(${JSON.stringify(items)}::jsonb) with ordinality as list(item, position)`);
}

/** The concepts of the company among these ids. */
export async function knownConcepts(tx: Transaction, ids: string[]): Promise<Set<string>> {
  const { rows } = await tx.execute<{ id: string }>(sql`select id from concepts where id = any(${sql.param(ids)}::uuid[])`);
  return new Set(rows.map(({ id }) => id));
}

export type ListedTemplate = Saved<TemplateFields> & { concepts: number; by_m2: boolean; by_level: boolean };

export async function listTemplates(tx: Transaction, { after, limit }: Page, archived: boolean): Promise<ListedTemplate[]> {
  const { rows } = await tx.execute<ListedTemplate>(sql`
    select ${templates.columns}, uses.* from quote_templates t
    cross join lateral (
      select count(*)::int as concepts, coalesce(bool_or(per_m2 > 0), false) as by_m2, coalesce(bool_or(per_level > 0), false) as by_level
      from quote_template_items i where i.template_id = t.id) uses
    where (archived_at is not null) = ${archived} ${after ? sql`and (lower(name), id) > (lower(${after[0]}), ${after[1]}::uuid)` : sql``}
    order by lower(name), id limit ${limit + 1}`);
  return rows;
}
