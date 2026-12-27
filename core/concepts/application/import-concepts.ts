import { randomUUID } from 'node:crypto';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { mul } from '@/core/shared/money';
import { authorize } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { conceptNames, concepts, type ConceptFields } from '@/db/concepts';
import { findOrganization } from '@/db/organizations';
import { createRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { readTable } from '@/lib/server/read-table';
import { conceptFields } from './concepts';

const maxRows = 1000;
const columns = { concepto: 'name', partida: 'category', unidad: 'unit', costo: 'cost' } as const;
const empty = { name: 'Sin concepto', category: 'Sin partida', unit: 'Sin unidad', cost: 'Sin costo' };
type Column = keyof typeof empty;
type Problem = { row: number; name: string; cost: string; problem: string };

const plain = (text: string) => text.toLocaleLowerCase('es-MX').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
const same = (name: string) => name.normalize('NFC').toLocaleLowerCase('es-MX').replace(/\s+/g, ' ').trim();

/** `$1,150.50` or `1150.5`, in cents. */
function readCost(text: string): number | undefined {
  const amount = text.replace(/^\$|MXN$/gi, '').trim();
  if (!/^(\d{1,3}(,\d{3})+|\d{1,12})(\.\d+)?$/.test(amount)) return undefined;
  const [whole, decimals = ''] = amount.replaceAll(',', '').split('.');
  return Number(mul(100n, `${whole}.${decimals.slice(0, 6) || '0'}`));
}

function readRow(cells: Record<Column, string>): ConceptFields | string {
  for (const column of Object.keys(empty) as Column[]) if (!cells[column]) return empty[column];
  const cost_cents = readCost(cells.cost);
  if (cost_cents === undefined) return 'Costo no válido';
  const { name, category, unit } = cells;
  const { data, error } = conceptFields.safeParse({ name, category, unit, cost_cents });
  return data ?? error!.issues[0]!.message;
}

/** Adds the rows that are right and says what is wrong with the rest. With `dryRun` it only checks. */
export async function importConcepts(person: AuthContext, file: Uint8Array, dryRun: boolean, db: Database = database()) {
  authorize(person, 'concept.write');
  const [titles = [], ...rows] = await readTable(file);
  const places = Object.entries(columns).map(([title, column]) => [column, titles.map(plain).indexOf(title), title] as const);
  const missing = places.filter(([, place]) => place < 0).map(([, , title]) => title);
  if (missing.length > 0) {
    const message = `La primera fila debe tener las columnas concepto, partida, unidad y costo. Falta: ${missing.join(', ')}.`;
    throw new AppError('VALIDATION_FAILED', message, { file: message });
  }
  // The row numbers are the ones that the person sees in the spreadsheet.
  const filled = rows.map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(places.map(([column, place]) => [column, cells[place] ?? ''])) as Record<Column, string> }))
    .filter(({ cells }) => Object.values(cells).some(Boolean));
  if (filled.length === 0 || filled.length > maxRows) {
    const message = filled.length === 0 ? 'El archivo no tiene conceptos.' : `El archivo tiene ${filled.length} conceptos. Sube hasta ${maxRows} a la vez.`;
    throw new AppError('VALIDATION_FAILED', message, { file: message });
  }

  return withOrganization(db, person.organizationId, async (tx) => {
    // Two people importing the same list at once: the second one finds the concepts of the first.
    if (!dryRun) await findOrganization(tx, person.organizationId, true);
    const known = new Set((await conceptNames(tx)).map(same));
    const inFile = new Set<string>();
    const problems: Problem[] = [];
    const ready: ConceptFields[] = [];
    for (const { row, cells } of filled) {
      const concept = readRow(cells);
      const name = same(cells.name);
      const problem = typeof concept === 'string' ? concept : known.has(name) ? 'Ya existe' : inFile.has(name) ? 'Repetido en el archivo' : undefined;
      if (problem) problems.push({ row, name: cells.name, cost: cells.cost, problem });
      else {
        inFile.add(name);
        ready.push(concept as ConceptFields);
      }
    }
    if (!dryRun) for (const concept of ready) await createRecord(tx, concepts, person, randomUUID(), concept, `Importó ${concept.name} al catálogo.`);
    return { rows: filled.length, valid: ready.length, imported: dryRun ? 0 : ready.length, problems };
  });
}
