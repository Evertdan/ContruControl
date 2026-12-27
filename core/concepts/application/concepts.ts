import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { concepts, listConcepts, type Concept } from '@/db/concepts';
import { archiveRecord, createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields, requiredText, text } from '@/lib/server/fields';
import { toPage, type Page } from '@/lib/server/page';
import { initialConcepts } from './initial-concepts.ts';

const fields = {
  name: requiredText(200),
  category: requiredText(100),
  unit: text(20).min(1, 'Escribe la unidad.'),
  cost_cents: z.int('Escribe el costo.').nonnegative('Escribe un costo de cero o más.'),
};
export const conceptFields = z.strictObject(fields);
const newConcept = z.strictObject({ id: z.uuid().toLowerCase(), ...fields });
const conceptChanges = z.strictObject({ version: z.int().positive(), ...fields });
const invalid = 'Revisa los datos del concepto.';

export async function createConcept(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'concept.write');
  const { id, ...concept } = readFields(newConcept, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => createRecord(tx, concepts, person, id, concept, `Agregó ${concept.name} al catálogo.`));
}

export async function getConcept(person: AuthContext, id: string, db: Database = database()) {
  authorize(person, 'concept.read');
  return withOrganization(db, person.organizationId, (tx) => findRecord(tx, concepts, id));
}

export async function getConcepts(person: AuthContext, page: Page, archived: boolean, q = '', db: Database = database()) {
  authorize(person, 'concept.read');
  const rows: Concept[] = await withOrganization(db, person.organizationId, (tx) => listConcepts(tx, page, archived, q));
  return toPage(rows, page, ({ name }) => name);
}

/** A quote copies the cost of its concepts, so a new cost only reaches the next ones. */
export async function editConcept(person: AuthContext, id: string, input: unknown, db: Database = database()) {
  authorize(person, 'concept.write');
  const { version, ...concept } = readFields(conceptChanges, input, invalid);
  return withOrganization(db, person.organizationId, (tx) => editRecord(tx, concepts, person, id, version, concept, `Editó ${concept.name} en el catálogo.`));
}

export async function archiveConcept(person: AuthContext, id: string, archived: boolean, db: Database = database()) {
  authorize(person, 'concept.write');
  return withOrganization(db, person.organizationId, (tx) => archiveRecord(tx, concepts, person, id, archived, ({ name }) => `${name} del catálogo`));
}

/** A new company starts with these concepts. It takes the transaction that creates the company. */
export async function addInitialConcepts(tx: Transaction, author: Pick<AuthContext, 'organizationId' | 'userId'>): Promise<void> {
  for (const concept of initialConcepts) await createRecord(tx, concepts, author, randomUUID(), concept, `Agregó ${concept.name} al catálogo.`);
}
