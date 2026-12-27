import { strToU8, zipSync } from 'fflate';
import Papa from 'papaparse';

/** `money` is in cents, and a `date` is YYYY-MM-DD. */
export type Column = { title: string; kind: 'text' | 'money' | 'number' | 'date' };
export type Cell = string | number | null;
export type Table = { name: string; columns: Column[]; rows: Cell[][] };

/** The first letters that a spreadsheet takes for a formula. The last ones are there because Excel skips them. */
const formula = /^[=+\-@\t\r\n]/;
const plain = (cell: Cell, kind: Column['kind']) => {
  if (cell === null) return '';
  if (kind === 'money') return (Number(cell) / 100).toFixed(2);
  return kind === 'text' && formula.test(String(cell)) ? `'${cell}` : String(cell);
};

/** With the mark that lets Excel read the accents. Each table goes under its name if there are several. */
export function writeCsv(tables: Table[]): Uint8Array<ArrayBuffer> {
  const parts = tables.map(({ name, columns, rows }) => [...(tables.length > 1 ? [[plain(name, 'text')]] : []), columns.map(({ title }) => title), ...rows.map((row) => row.map((cell, i) => plain(cell, columns[i]!.kind)))]);
  return new TextEncoder().encode(`\ufeff${parts.map((lines) => Papa.unparse(lines)).join('\r\n\r\n')}\r\n`);
}

const DAY = 86_400_000;
// XML has no way to write these, not even escaped.
const invalid = /[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;
const xml = (text: string) => text.toWellFormed().replace(invalid, '').replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const links = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const content = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
/** The place of each style in `cellXfs`. */
const styles = { text: 0, number: 0, money: 1, date: 2, title: 3 };
const stylesheet = `${head}<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="14" applyNumberFormat="1"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`;

const textCell = (text: string, style: number) => `<c t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
function cellOf(cell: Cell, kind: Column['kind']): string {
  if (cell === null) return '<c/>';
  if (kind === 'text') return textCell(String(cell), styles.text); // text stays text, whatever it starts with
  const value = kind === 'money' ? Number(cell) / 100 : kind === 'date' ? Date.parse(String(cell)) / DAY + 25_569 : Number(cell);
  return `<c s="${styles[kind]}"><v>${value}</v></c>`;
}
const sheet = ({ columns, rows }: Table) => `${head}<worksheet xmlns="${main}"><cols>${columns.map(({ kind }, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 || kind === 'text' ? 28 : 16}" customWidth="1"/>`).join('')}</cols><sheetData><row>${columns.map(({ title }) => textCell(title, styles.title)).join('')}</row>${rows.map((row) => `<row>${row.map((cell, i) => cellOf(cell, columns[i]!.kind)).join('')}</row>`).join('')}</sheetData></worksheet>`;

/** An Excel file with a sheet for each table. */
export function writeExcel(tables: Table[]): Uint8Array<ArrayBuffer> {
  const each = (write: (n: number, table: Table) => string) => tables.map((table, i) => write(i + 1, table)).join('');
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${content}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${content}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${content}.worksheet+xml"/>`)}</Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${links}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${main}" xmlns:r="${links}"><sheets>${each((n, { name }) => `<sheet name="${xml(name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31))}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${links}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${tables.length + 1}" Type="${links}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': stylesheet,
  };
  for (const [i, table] of tables.entries()) parts[`xl/worksheets/sheet${i + 1}.xml`] = sheet(table);
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)]))) as Uint8Array<ArrayBuffer>;
}
