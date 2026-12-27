import { readSheet } from 'read-excel-file/universal-single-thread';
import { expect, test } from 'vitest';
import { readTable } from './read-table';
import { writeCsv, writeExcel, type Table } from './spreadsheet';

const list: Table = {
  name: 'Clientes: enero/febrero de 2026 y más',
  columns: [{ title: 'Cliente', kind: 'text' }, { title: 'Saldo', kind: 'money' }, { title: 'Vence', kind: 'date' }, { title: 'Obras', kind: 'number' }],
  rows: [['García & "Hijos" <S.A.>', -30_044_05, '2026-01-29', 2], ['=1+1', 0, null, 0], ['+52 771', 1, '2024-02-29', 1], ['-2', 1, null, 1], ['@SUM(A1)', 1, null, 1], ['\t=1', 1, null, 1]],
};

test('an Excel file keeps amounts and dates as such, and a formula as text', async () => {
  const rows = await readSheet(writeExcel([list, { ...list, name: 'Otra' }]).buffer);
  expect(rows[0]).toEqual(['Cliente', 'Saldo', 'Vence', 'Obras']);
  expect(rows[1]).toEqual(['García & "Hijos" <S.A.>', -30_044.05, new Date('2026-01-29T00:00:00Z'), 2]);
  expect(rows.slice(2).map(([name]) => name)).toEqual(['=1+1', '+52 771', '-2', '@SUM(A1)', expect.stringContaining('=1')]);
  expect(rows[3]![2]).toEqual(new Date('2024-02-29T00:00:00Z'));
});

test('a CSV opens with its accents, and no text runs as a formula', async () => {
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(writeCsv([list]));
  expect(text.startsWith('\ufeffCliente,Saldo,Vence,Obras\r\n')).toBe(true);
  const rows = await readTable(writeCsv([list]));
  expect(rows[1]).toEqual(['García & "Hijos" <S.A.>', '-30044.05', '2026-01-29', '2']);
  expect(rows.slice(2, 7).map(([name]) => name)).toEqual(["'=1+1", "'+52 771", "'-2", "'@SUM(A1)", "'\t=1"]);
});

test('several tables go one after another with their names', () => {
  expect(new TextDecoder().decode(writeCsv([list, { name: 'Vacía', columns: [{ title: 'Nada', kind: 'text' }], rows: [] }]))).toContain('\r\n\r\nVacía\r\nNada\r\n');
});
