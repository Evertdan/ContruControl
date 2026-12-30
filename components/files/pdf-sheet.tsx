'use client';
import { useCallback, useEffect, useState } from 'react';
import { askPdf } from './pdf';
import { PdfPage, printPages, usePdfPages } from './pdf-pages';
import { asShared, download, shareFile } from './share';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { Sheet } from '../ui/sheet';
import { LoadingList } from '../ui/states';

type Ready = { url: string; /** Read once: for the preview and to share. */ content?: Blob | undefined; /** Only if this phone can share it. */ file?: File | undefined };
async function prepare(address: string, gone: string, name: string, ask?: string): Promise<Ready | { problem: string }> {
  const answer = await askPdf(address, gone, ask);
  if ('problem' in answer) return answer;
  const content = await download(answer.url);
  return { ...answer, content, file: content && asShared(content, `${name}.pdf`, 'application/pdf') };
}

type Props = { title: string; /** The route that gives the address of the PDF. */ address: string; /** What it asks for, as JSON. */ ask?: string; gone: string; name: string; onClose: () => void };
/** Shows the PDF and offers it: the phone only opens its menu to share right after a tap. */
export function PdfSheet({ title, address, ask, gone, name, onClose }: Props) {
  const [turn, setTurn] = useState(0);
  const [found, setFound] = useState<{ turn: number; result: Ready | { problem: string } }>();
  const [failure, setFailure] = useState<string>();
  const [isUndrawable, setIsUndrawable] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const fail = useCallback(() => setIsUndrawable(true), []);
  useEffect(() => {
    let isCurrent = true;
    prepare(address, gone, name, ask).then((result) => { if (isCurrent) setFound({ turn, result }); });
    return () => { isCurrent = false; };
  }, [address, ask, gone, name, turn]);
  const result = found?.turn === turn ? found.result : undefined;
  const ready = result && 'url' in result ? result : undefined;
  const read = usePdfPages(ready?.content);
  const pages = ready && (!ready.content || isUndrawable ? 'failed' : read);
  const print = (drawn: Exclude<typeof read, 'failed' | undefined>) => {
    setIsPrinting(true);
    printPages(drawn).catch(() => setFailure('No pudimos preparar la impresión. Descarga el archivo.')).finally(() => setIsPrinting(false));
  };
  const actions = ready && (
    <>
      {ready.file && <Button variant="secondary" className="cc-only-phone" onClick={() => void shareFile(ready.file!).then(setFailure)}><Icon name="upload" />Compartir</Button>}
      {Array.isArray(pages) && <Button variant="secondary" className="cc-only-desktop" busy={isPrinting} onClick={() => print(pages)}><Icon name="file" />Imprimir</Button>}
      <a className="cc-btn cc-btn--primary" href={ready.url}><Icon name="download" /><span>Descargar<span className="cc-view__wide"> PDF</span></span></a>
    </>
  );
  return (
    <Sheet open title={title} view={{ subtitle: 'Vista previa del PDF', actions }} onClose={onClose}>
      {failure && <Alert tone="error">{failure}</Alert>}
      {/* The keyboard scrolls it. */}
      <div className="cc-pdf" role="region" aria-label="Documento" tabIndex={0}>
        {!result && <div className="cc-pdf__state"><LoadingList label="Preparando el PDF" /></div>}
        {result && 'problem' in result && <div className="cc-pdf__state"><Alert tone="error" action={<Button variant="tertiary" onClick={() => setTurn(turn + 1)}>Reintentar</Button>}>{result.problem}</Alert></div>}
        {ready && !pages && <div className="cc-pdf__state"><LoadingList label="Dibujando la vista previa" /></div>}
        {pages === 'failed' && <p className="cc-pdf__state">No pudimos mostrar la vista previa. Puedes descargar el archivo{ready?.file && <span className="cc-view__narrow"> o compartirlo</span>}.</p>}
        {Array.isArray(pages) && pages.map((page, index) => <PdfPage key={index} page={page} label={`Página ${index + 1} de ${pages.length}`} onFail={fail} />)}
      </div>
    </Sheet>
  );
}
