'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { PdfSheet } from './pdf-sheet';
import { shareFile } from './share';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Sheet } from '../ui/sheet';

const formats = [['xlsx', 'Excel'], ['pdf', 'PDF'], ['csv', 'CSV']] as const;
type Format = (typeof formats)[number][0];
const failed = 'Algo falló de nuestro lado. Inténtalo de nuevo.';

async function readFile(ask: string, name: string): Promise<File | { problem: string }> {
  try {
    const answer = await fetch('/api/exports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ask, signal: AbortSignal.timeout(60_000) });
    if (!answer.ok) return { problem: (await answer.json()).error?.message ?? failed };
    const content = await answer.blob();
    return new File([content], name, { type: content.type });
  } catch {
    return { problem: navigator.onLine ? failed : 'Conéctate a internet para exportar.' };
  }
}

type Props = { type: string; /** What it is, and the name of the file. */ title: string; /** The same ones of the screen; the empty ones do not travel. */ filters?: Record<string, string>; /** The filters of the complete list, when the screen shows only a part. */ all?: Record<string, string> | undefined; /** What goes out with the filters of the screen, when it already knows it: how many, and what they add up to. */ summary?: string | undefined };
const used = (filters: Record<string, string>) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value));

/** The button of a list that takes it out, complete or as it is filtered on the screen. */
export function ExportList(props: Props) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setIsOpen(true)}>Exportar</Button>
      {isOpen && <Choose {...props} onClose={() => setIsOpen(false)} />}
    </>
  );
}

function Choose({ type, title, filters = {}, all, summary, onClose }: Props & { onClose: () => void }) {
  const [format, setFormat] = useState<Format>('xlsx');
  const [isAll, setIsAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isPdf, setIsPdf] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [ready, setReady] = useState<{ file: File; url: string }>();
  useEffect(() => () => { if (ready) URL.revokeObjectURL(ready.url); }, [ready]);
  const ask = JSON.stringify({ type, format, filters: used(isAll && all ? all : filters) });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (format === 'pdf') return setIsPdf(true);
    setBusy(true);
    setProblem(undefined);
    const file = await readFile(ask, `${title}.${format}`);
    setBusy(false);
    if ('problem' in file) setProblem(file.problem);
    else setReady({ file, url: URL.createObjectURL(file) });
  }
  if (isPdf) return <PdfSheet title={`${title} en PDF`} address="/api/exports" ask={ask} gone="No encontramos esta lista." name={title} onClose={onClose} />;
  const canShare = ready && navigator.canShare?.({ files: [ready.file] });
  return (
    <Sheet open title={`Exportar ${title.toLowerCase()}`} onClose={onClose}>
      {problem && <Alert tone="error">{problem}</Alert>}
      {ready ? (
        <>
          <p>El archivo está listo.</p>
          <div className="cc-row">
            {canShare && <Button variant="secondary" onClick={() => void shareFile(ready.file).then(setProblem)}>Compartir</Button>}
            <a className="cc-btn cc-btn--primary" href={ready.url} download={ready.file.name}>Descargar</a>
          </div>
        </>
      ) : (
        <form className="cc-form cc-export" onSubmit={submit}>
          {summary && !isAll && <p className="cc-note">{summary}</p>}
          <fieldset className="cc-choices">
            <legend>Formato</legend>
            <div className="cc-options cc-options--three">{formats.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="format" checked={format === value} onChange={() => setFormat(value)} />{label}</label>)}</div>
          </fieldset>
          {all && (
            <fieldset className="cc-choices">
              <legend>Incluir</legend>
              <div className="cc-options">{([[false, 'Solo lo que ves'], [true, 'Todo']] as const).map(([value, label]) => <label key={label} className="cc-choice"><input type="radio" name="rows" checked={isAll === value} onChange={() => setIsAll(value)} />{label}</label>)}</div>
            </fieldset>
          )}
          <div className="cc-row">
            <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" busy={busy}>Exportar</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
