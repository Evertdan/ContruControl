'use client';
import { useEffect, useState } from 'react';
import { askPdf } from './pdf';
import { fileToShare, shareFile } from './share';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Sheet } from '../ui/sheet';
import { LoadingList } from '../ui/states';

type Ready = { url: string; /** Only if this phone can share it. */ file?: File | undefined };
async function prepare(address: string, gone: string, name: string, ask?: string): Promise<Ready | { problem: string }> {
  const answer = await askPdf(address, gone, ask);
  return 'problem' in answer ? answer : { ...answer, file: await fileToShare(answer.url, `${name}.pdf`, 'application/pdf') };
}

type Props = { title: string; /** The route that gives the address of the PDF. */ address: string; /** What it asks for, as JSON. */ ask?: string; gone: string; name: string; onClose: () => void };
/** Prepares a PDF and then offers it: the phone only opens its menu to share right after a tap. */
export function PdfSheet({ title, address, ask, gone, name, onClose }: Props) {
  const [turn, setTurn] = useState(0);
  const [found, setFound] = useState<{ turn: number; result: Ready | { problem: string } }>();
  const [failure, setFailure] = useState<string>();
  useEffect(() => {
    let isCurrent = true;
    prepare(address, gone, name, ask).then((result) => { if (isCurrent) setFound({ turn, result }); });
    return () => { isCurrent = false; };
  }, [address, ask, gone, name, turn]);
  const result = found?.turn === turn ? found.result : undefined;
  const ready = result && 'url' in result ? result : undefined;
  return (
    <Sheet open title={title} onClose={onClose}>
      {!result && <LoadingList label="Preparando el PDF" />}
      {result && 'problem' in result && <Alert tone="error" action={<Button variant="tertiary" onClick={() => setTurn(turn + 1)}>Reintentar</Button>}>{result.problem}</Alert>}
      {failure && <Alert tone="error">{failure}</Alert>}
      {ready && (
        <>
          <p>El PDF está listo.</p>
          <div className="cc-row">
            {ready.file && <Button variant="secondary" onClick={() => void shareFile(ready.file!).then(setFailure)}>Compartir</Button>}
            <a className="cc-btn cc-btn--primary" href={ready.url}>Descargar</a>
          </div>
        </>
      )}
    </Sheet>
  );
}
