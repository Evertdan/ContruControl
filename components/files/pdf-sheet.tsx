'use client';
import { useEffect, useState } from 'react';
import { askPdf } from './pdf';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Sheet } from '../ui/sheet';
import { LoadingList } from '../ui/states';

type Ready = { url: string; /** Only if this phone can share it. */ file?: File };
async function prepare(address: string, gone: string, name: string): Promise<Ready | { problem: string }> {
  const answer = await askPdf(address, gone);
  if ('problem' in answer || typeof navigator.share !== 'function') return answer;
  try {
    const content = await fetch(answer.url, { signal: AbortSignal.timeout(20_000) });
    const file = new File([await content.blob()], `${name}.pdf`, { type: 'application/pdf' });
    return content.ok && navigator.canShare?.({ files: [file] }) ? { ...answer, file } : answer;
  } catch { return answer; }
}

type Props = { title: string; /** The route that gives the address of the PDF. */ address: string; gone: string; name: string; onClose: () => void };
/** Prepares a PDF and then offers it: the phone only opens its menu to share right after a tap. */
export function PdfSheet({ title, address, gone, name, onClose }: Props) {
  const [turn, setTurn] = useState(0);
  const [found, setFound] = useState<{ turn: number; result: Ready | { problem: string } }>();
  const [failure, setFailure] = useState<string>();
  useEffect(() => {
    let isCurrent = true;
    prepare(address, gone, name).then((result) => { if (isCurrent) setFound({ turn, result }); });
    return () => { isCurrent = false; };
  }, [address, gone, name, turn]);
  const result = found?.turn === turn ? found.result : undefined;
  const ready = result && 'url' in result ? result : undefined;
  async function share(file: File) {
    setFailure(undefined);
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      // Closing the menu is not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFailure('No pudimos abrir el menú para compartir. Descarga el PDF.');
    }
  }
  return (
    <Sheet open title={title} onClose={onClose}>
      {!result && <LoadingList label="Preparando el PDF" />}
      {result && 'problem' in result && <Alert tone="error" action={<Button variant="tertiary" onClick={() => setTurn(turn + 1)}>Reintentar</Button>}>{result.problem}</Alert>}
      {failure && <Alert tone="error">{failure}</Alert>}
      {ready && (
        <>
          <p>El PDF está listo.</p>
          <div className="cc-row">
            {ready.file && <Button variant="secondary" onClick={() => void share(ready.file!)}>Compartir</Button>}
            <a className="cc-btn cc-btn--primary" href={ready.url}>Descargar</a>
          </div>
        </>
      )}
    </Sheet>
  );
}
