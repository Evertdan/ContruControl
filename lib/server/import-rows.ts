import { AppError } from '@/core/shared/errors';
import { mul } from '@/core/shared/money';
import { readTable } from './read-table';

const maxRows = 1000;
const plain = (text: string) => text.toLocaleLowerCase('es-MX').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
/** Two names that a person reads as the same one. */
export const same = (name: string) => name.normalize('NFC').toLocaleLowerCase('es-MX').replace(/\s+/g, ' ').trim();

/** `$1,150.50` or `1150.5`, in cents. */
export function readCents(text: string): number | undefined {
  const amount = text.replace(/^\$|MXN$/gi, '').trim();
  if (!/^(\d{1,3}(,\d{3})+|\d{1,12})(\.\d+)?$/.test(amount)) return undefined;
  const [whole, decimals = ''] = amount.replaceAll(',', '').split('.');
  return Number(mul(100n, `${whole}.${decimals.slice(0, 6) || '0'}`));
}

const wrongFile = (message: string) => new AppError('VALIDATION_FAILED', message, { file: message });

/** The rows with something in them, by the titles of the first one. The numbers are the ones that the person sees in the spreadsheet. */
export async function readRows<Column extends string>(file: Uint8Array, columns: readonly Column[]): Promise<{ row: number; cells: Record<Column, string> }[]> {
  const [titles = [], ...rows] = await readTable(file);
  const places = columns.map((column) => [column, titles.map(plain).indexOf(column)] as const);
  const missing = places.filter(([, place]) => place < 0).map(([column]) => column);
  if (missing.length > 0) throw wrongFile(`La primera fila debe tener las columnas ${columns.slice(0, -1).join(', ')} y ${columns.at(-1)}. Falta: ${missing.join(', ')}.`);
  const filled = rows.map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(places.map(([column, place]) => [column, cells[place] ?? ''])) as Record<Column, string> }))
    .filter(({ cells }) => Object.values(cells).some(Boolean));
  if (filled.length === 0) throw wrongFile('El archivo no tiene conceptos.');
  if (filled.length > maxRows) throw wrongFile(`El archivo tiene ${filled.length} conceptos. Sube hasta ${maxRows} a la vez.`);
  return filled;
}
