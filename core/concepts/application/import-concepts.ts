import { randomUUID } from 'node:crypto';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { centsOf } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { conceptNames, concepts, type ConceptFields } from '@/db/concepts';
import { findOrganization } from '@/db/organizations';
import { createRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { readRows, same } from '@/lib/server/import-rows';
import { conceptFields } from './concepts';

const columns = ['concepto', 'partida', 'unidad', 'costo'] as const;
type Cells = Record<(typeof columns)[number], string>;
type Problem = { row: number; name: string; cost: string; problem: string };

function readRow(cells: Cells): ConceptFields | string {
  for (const column of columns) if (!cells[column]) return `Sin ${column}`;
  const cost_cents = centsOf(cells.costo);
  if (cost_cents === undefined) return 'Costo no válido';
  const { data, error } = conceptFields.safeParse({ name: cells.concepto, category: cells.partida, unit: cells.unidad, cost_cents });
  return data ?? error!.issues[0]!.message;
}

/** Adds the rows that are right and says what is wrong with the rest. With `dryRun` it only checks. */
export async function importConcepts(person: AuthContext, file: Uint8Array, dryRun: boolean, db: Database = database()) {
  authorize(person, 'concept.write');
  const filled = await readRows(file, columns);
  return withOrganization(db, person.organizationId, async (tx) => {
    // Two people importing the same list at once: the second one finds the concepts of the first.
    if (!dryRun) await findOrganization(tx, person.organizationId, true);
    const known = new Set((await conceptNames(tx)).map(same));
    const inFile = new Set<string>();
    const problems: Problem[] = [];
    const ready: ConceptFields[] = [];
    for (const { row, cells } of filled) {
      const concept = readRow(cells);
      const name = same(cells.concepto);
      const problem = typeof concept === 'string' ? concept : known.has(name) ? 'Ya existe' : inFile.has(name) ? 'Repetido en el archivo' : undefined;
      if (problem) problems.push({ row, name: cells.concepto, cost: cells.costo, problem });
      else {
        inFile.add(name);
        ready.push(concept as ConceptFields);
      }
    }
    if (!dryRun) for (const concept of ready) await createRecord(tx, concepts, person, randomUUID(), concept, `Importó ${concept.name} al catálogo.`);
    return { rows: filled.length, valid: ready.length, imported: dryRun ? 0 : ready.length, problems };
  });
}
