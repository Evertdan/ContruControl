import type { ReactNode } from 'react';

export type Column<Row> = { key: string; header: string; numeric?: boolean; /** Of the whole list, under the column. */ total?: ReactNode; cell: (row: Row) => ReactNode };
type Props<Row> = { caption: string; columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row) => string; empty: ReactNode };

/** A table on wide screens; on phones each row reads as a card with its labels. */
export function DataTable<Row>({ caption, columns, rows, rowKey, empty }: Props<Row>) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <div className="cc-table-box"><table className="cc-table">
      <caption>{caption}</caption>
      <thead>
        <tr>{columns.map((c) => <th key={c.key} scope="col" data-numeric={c.numeric}>{c.header}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((c) => <td key={c.key} data-label={c.header} data-numeric={c.numeric}>{c.cell(row)}</td>)}
          </tr>
        ))}
      </tbody>
      {columns.some(({ total }) => total !== undefined) && (
        <tfoot>
          <tr>{columns.map((c) => <td key={c.key} data-label={c.header} data-numeric={c.numeric}>{c.total}</td>)}</tr>
        </tfoot>
      )}
    </table></div>
  );
}
