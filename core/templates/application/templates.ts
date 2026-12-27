import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { archiveRecord, createRecord, editRecord, findRecord, type Lines } from '@/db/records';
import { knownConcepts, listTemplates, replaceTemplateItems, templateItems, templates, type TemplateItem } from '@/db/templates';
import { withOrganization, type Transaction } from '@/db/tenant';
import { decimal, optional, readFields, requiredText, text } from '@/lib/server/fields';
import { toPage, type Page } from '@/lib/server/page';

const amount = (decimals: number) => decimal(decimals, `Escribe un número de hasta ${decimals} decimales.`);
const item = z
  .strictObject({ concept_id: z.uuid().toLowerCase(), fixed_quantity: amount(4), per_m2: amount(6), per_level: amount(6) })
  .refine((rule) => [rule.fixed_quantity, rule.per_m2, rule.per_level].some((value) => value !== '0'), 'Escribe una cantidad fija, por m² o por nivel.');
const fields = {
  name: requiredText(200),
  description: optional(text(500)),
  items: z.array(item, 'Agrega al menos un concepto.').min(1, 'Agrega al menos un concepto.').max(200, 'Máximo 200 conceptos.')
    .refine((items) => new Set(items.map(({ concept_id }) => concept_id)).size === items.length, 'Un concepto está repetido.'),
};
const newTemplate = z.strictObject({ id: z.uuid().toLowerCase(), ...fields });
const templateChanges = z.strictObject({ version: z.int().positive(), ...fields });
const invalid = 'Revisa los datos de la plantilla.';

const asText = (items: TemplateItem[]) => JSON.stringify(items.map(({ concept_id, fixed_quantity, per_m2, per_level }) => [concept_id, fixed_quantity, per_m2, per_level]));
const linesOf = (tx: Transaction, { organizationId, userId }: AuthContext, id: string, items: TemplateItem[]): Lines => ({
  value: asText(items),
  attach: (template) => withItems(tx, template),
  read: async () => asText(await templateItems(tx, id)),
  save: () => replaceTemplateItems(tx, organizationId, userId, id, items),
});

async function checkConcepts(tx: Transaction, items: TemplateItem[]) {
  const known = await knownConcepts(tx, items.map(({ concept_id }) => concept_id));
  const missing = items.flatMap(({ concept_id }, index) => (known.has(concept_id) ? [] : [[`items.${index}.concept_id`, 'No encontramos este concepto.']]));
  if (missing.length > 0) throw new AppError('VALIDATION_FAILED', invalid, Object.fromEntries(missing));
}
export const withItems = async <T extends { id: string }>(tx: Transaction, template: T) => ({ ...template, items: await templateItems(tx, template.id) });

export async function createTemplate(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'concept.write');
  const { id, items, ...template } = readFields(newTemplate, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    await checkConcepts(tx, items);
    const { record, created } = await createRecord(tx, templates, person, id, template, `Creó la plantilla ${template.name}.`, linesOf(tx, person, id, items));
    return { record: await withItems(tx, record), created };
  });
}

export async function getTemplate(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'concept.read');
  return withOrganization(db, person.organizationId, async (tx) => withItems(tx, await findRecord(tx, templates, id)));
}

export async function getTemplates(person: AuthContext, page: Page, archived: boolean, db: Database = database()) {
  authorize(person, 'concept.read');
  return toPage(await withOrganization(db, person.organizationId, (tx) => listTemplates(tx, page, archived)), page, ({ name }) => name);
}

export async function editTemplate(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'concept.write');
  const { version, items, ...template } = readFields(templateChanges, input, invalid);
  return withOrganization(db, person.organizationId, async (tx) => {
    await checkConcepts(tx, items);
    return withItems(tx, await editRecord(tx, templates, person, id, version, template, `Editó la plantilla ${template.name}.`, linesOf(tx, person, id, items)));
  });
}

export async function archiveTemplate(person: AuthContext, id: string, archived: boolean, db: Database = database()) {
  authorize(person, 'concept.write');
  return withOrganization(db, person.organizationId, async (tx) => withItems(tx, await archiveRecord(tx, templates, person, id, archived, ({ name }) => `la plantilla ${name}`)));
}
