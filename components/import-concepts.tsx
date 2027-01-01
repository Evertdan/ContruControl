'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FilePicker } from '@/components/ui/file-picker';
import { Sheet } from '@/components/ui/sheet';
import { DataTable } from '@/components/ui/table';
import { useSend } from '@/components/use-send';

type Report = { rows: number; valid: number; imported: number; problems: { row: number; name: string; cost?: string; problem: string }[]; /** Of a budget: the lines that the file adds. */ new_categories?: string[] };
const concepts = (count: number) => (count === 1 ? '1 concepto' : `${count} conceptos`);

type Props = { /** Where the file is sent. */ url: string; title: string; columns: string; template: string; onClose: () => void; onDone: (notice: string) => void };

/** First it only checks the file and says what is wrong with each row; then it adds the rows that are right. */
export function ImportConcepts({ url, title, columns, template, onClose, onDone }: Props) {
  const { busy, problem, send, forget } = useSend();
  const [file, setFile] = useState<File>();
  const [report, setReport] = useState<Report>();
  async function review() {
    if (file) setReport(await send<Report>('POST', `${url}?dry_run=true`, file));
  }
  async function add() {
    const done = file && await send<Report>('POST', url, file);
    if (done) onDone(`Importamos ${concepts(done.imported)}.${done.problems.length > 0 ? ` ${done.problems.length === 1 ? 'Quedó 1 fila' : `Quedaron ${done.problems.length} filas`} sin importar.` : ''}`);
  }
  const wrong = report?.problems.length ?? 0;
  return (
    <Sheet open title={report ? 'Revisar antes de importar' : title} onClose={() => { if (!busy) onClose(); }}>
      {problem && !problem.fields.file && <Alert tone="error">{problem.message}</Alert>}
      {!report && (
        <>
          <FilePicker label="Elegir Excel o CSV" accept=".xlsx,.csv" hint={`Hasta 5 MB. Columnas: ${columns}.`} file={file} error={problem?.fields.file} disabled={busy} onPick={(one) => { forget(); setFile(one); }} />
          <a className="cc-link" href={template} download>Descargar plantilla de ejemplo</a>
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
            <Button busy={busy} disabled={!file} onClick={review}>Revisar</Button>
          </div>
        </>
      )}
      {report && (
        <>
          <Alert tone={wrong > 0 ? 'warning' : 'success'}>{wrong > 0 ? `${wrong} de ${report.rows} ${report.rows === 1 ? 'fila necesita' : wrong === 1 ? 'filas necesita' : 'filas necesitan'} revisión. Las demás se pueden importar.` : `Todo está bien: ${concepts(report.valid)} por importar.`}</Alert>
          {report.new_categories && report.new_categories.length > 0 && <p>Partidas nuevas: {report.new_categories.join(', ')}.</p>}
          {wrong > 0 && (
            <div className="cc-scroll" role="region" aria-label="Filas por revisar" tabIndex={0}>
              <DataTable
                caption="Filas por revisar" rows={report.problems} rowKey={(one) => String(one.row)} empty={null}
                columns={[
                  { key: 'row', header: 'Fila', cell: (one) => one.row },
                  { key: 'name', header: 'Concepto', cell: (one) => one.name || 'Vacío' },
                  ...(report.problems.some(({ cost }) => cost !== undefined) ? [{ key: 'cost', header: 'Costo', numeric: true, cell: (one: Report['problems'][number]) => one.cost || 'Vacío' }] : []),
                  { key: 'problem', header: 'Problema', cell: (one) => one.problem },
                ]}
              />
            </div>
          )}
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={() => { forget(); setReport(undefined); }}>Volver</Button>
            <Button busy={busy} disabled={report.valid === 0} onClick={add}>{`Importar ${report.valid}`}</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}
