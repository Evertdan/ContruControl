import { unzipSync } from 'fflate';
import Papa from 'papaparse';
import { readSheet } from 'read-excel-file/universal-single-thread';
import { wrongFile as wrong } from './read-upload';

/** A small file can hide gigabytes; no price list opens to more than this. */
const maxOpenBytes = 20 * 1024 * 1024;
/** Blank lines count, so there is room for more than what a list has. */
const [maxLines, maxColumns] = [5000, 50];
const tooMuch = `La lista debe caber en ${maxLines} filas y ${maxColumns} columnas. Quita lo demás del archivo.`;

/** The text of each cell in the first sheet of an Excel file, or in a CSV as Excel saves it. */
export async function readTable(bytes: Uint8Array): Promise<string[][]> {
  const rows = isZip(bytes) ? await readExcel(bytes) : readCsv(bytes);
  // PostgreSQL cannot save these two.
  return rows.map((row) => row.map((cell) => String(cell ?? '').replaceAll('\0', '').toWellFormed().trim()));
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

async function readExcel(bytes: Uint8Array): Promise<unknown[][]> {
  const damaged = () => wrong('No pudimos abrir el archivo. Guárdalo como .xlsx o CSV e intenta de nuevo.');
  let open = 0;
  let parts: Record<string, Uint8Array>;
  try {
    // It reserves the size that each part declares, so a false one cannot pass the limit either.
    parts = unzipSync(bytes, { filter: ({ originalSize }) => (open += originalSize) <= maxOpenBytes });
  } catch {
    throw damaged();
  }
  if (open > maxOpenBytes) throw wrong('El archivo tiene demasiado contenido. Deja solo la lista de conceptos.');
  if (Object.values(parts).some(hasDistantCells)) throw wrong(tooMuch);
  return readSheet(bytes.slice().buffer).catch(() => { throw damaged(); });
}

/** The reader fills the space between cells: a single one in the last row and column would take all the memory. */
function hasDistantCells(part: Uint8Array): boolean {
  const xml = new TextDecoder().decode(part);
  if (!xml.includes('sheetData')) return false;
  for (const [, quoted] of xml.matchAll(/(?<![\w:.-])(?:r|mergeCell[^<>]*?\sref)\s*=\s*("[^"]*"|'[^']*')/g)) {
    for (const place of quoted!.slice(1, -1).split(':')) {
      const [, letters = '', line = '0'] = /^([A-Z]*)(\d*)$/.exec(place) ?? [undefined, 'ZZZ'];
      const column = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
      if (column > maxColumns || Number(line) > maxLines) return true;
    }
  }
  return false;
}

function readCsv(bytes: Uint8Array): string[][] {
  // The old .xls, a PDF or an image have bytes that no list has.
  if (bytes.subarray(0, 1024).some((byte) => byte < 9)) throw wrong('Ese archivo no es una lista. Guárdalo como .xlsx o CSV.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes); // how Excel saves a plain CSV in Windows
  }
  const { data, errors } = Papa.parse<string[]>(text, { delimitersToGuess: [',', ';', '\t'], preview: maxLines + 1 });
  // An open quote swallows the lines that follow, and they would be missing without anybody knowing.
  const open = errors.find(({ type }) => type === 'Quotes');
  if (open) throw wrong(`Revisa las comillas de la fila ${(open.row ?? 0) + 1}: falta cerrar una.`);
  if (data.length > maxLines || data.some((row) => row.length > maxColumns)) throw wrong(tooMuch);
  return data;
}
