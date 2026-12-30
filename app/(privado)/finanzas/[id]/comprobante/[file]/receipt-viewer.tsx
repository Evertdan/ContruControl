'use client';
import { useEffect, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { Amounts, type Detail, type Receipt } from '../../movement-detail';

/** The file, asked for before sharing: the phone only opens its menu right after a tap. Without it there is still the download. */
function useShareable(receipt: Receipt | undefined): File | undefined {
  const [ready, setReady] = useState<{ id: string; file: File }>();
  const { id, name, type } = receipt ?? {};
  useEffect(() => {
    if (!id || !name || !type || typeof navigator.share !== 'function') return;
    const stop = new AbortController();
    fetch(`/api/files/${id}`, { signal: stop.signal })
      .then(async (answer) => {
        if (!answer.ok) return;
        const file = new File([await answer.blob()], name, { type });
        if (navigator.canShare?.({ files: [file] })) setReady({ id, file });
      })
      .catch(() => undefined);
    return () => stop.abort();
  }, [id, name, type]);
  return ready && ready.id === id ? ready.file : undefined;
}

export function ReceiptViewer({ movementId, fileId }: { movementId: string; fileId: string }) {
  const { status, data, reload } = useLoad<Detail>(`/api/transactions/${movementId}`);
  const receipt = data?.files.find((one) => one.id === fileId && one.status === 'ready');
  const file = useShareable(receipt);
  const [hasFailed, setHasFailed] = useState(false);
  const [isBroken, setIsBroken] = useState(false);
  const isMissing = status === 404 || status === 422 || Boolean(data && !receipt);
  async function share() {
    setHasFailed(false);
    try {
      await navigator.share({ files: [file!] });
    } catch (error) {
      // Closing the menu is not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setHasFailed(true);
    }
  }
  const actions = receipt && (
    <>
      <a className="cc-btn cc-btn--secondary" href={`/api/files/${receipt.id}?download=true`}><Icon name="download" />Descargar</a>
      {file && <Button onClick={() => void share()}><Icon name="upload" />Compartir</Button>}
    </>
  );
  return (
    <Screen title="Comprobante" subtitle={data?.description} back={`/finanzas/${movementId}`} needs="expense.read" footer={actions && <div className="cc-row cc-row--fill">{actions}</div>}>
      {status === undefined && !data && <LoadingList label="Cargando el comprobante" />}
      {isMissing && <Message title="No encontramos este comprobante" detail="Puede que no termine de subir o que ya no tengas acceso a su obra." />}
      {status !== undefined && !isMissing && !data && <LoadProblem status={status} title="No pudimos cargar el comprobante" onRetry={reload} />}
      {data && receipt && (
        <>
          {hasFailed && <Alert tone="error">No pudimos abrir el menú para compartir. Descarga el archivo y envíalo desde tu teléfono.</Alert>}
          <div className="cc-only-desktop"><div className="cc-row">{actions}</div></div>
          <div className="cc-columns">
            <div className="cc-viewer">
              {receipt.type.startsWith('image/') && !isBroken
                // eslint-disable-next-line @next/next/no-img-element -- a private file, whose address ends
                ? <img src={`/api/files/${receipt.id}`} alt={`Comprobante ${receipt.name}`} onError={() => setIsBroken(true)} />
                : <p><Icon name="file" size={24} /><strong>{receipt.name}</strong><span>{isBroken ? 'No pudimos mostrar la imagen. Descárgala para verla.' : 'Descárgalo para verlo.'}</span></p>}
            </div>
            <Amounts movement={data} />
          </div>
        </>
      )}
    </Screen>
  );
}
