'use client';
import { type DragEvent, useEffect, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { FileProblem, prepareFile, type Prepared } from '@/lib/offline/photos';

/** Enough for a ticket, its invoice in PDF and XML, and some photos. */
const most = 5;
const isImage = ({ type }: Prepared) => type.startsWith('image/');

type Props = { title?: string; files: Prepared[]; disabled?: boolean; onChange: (files: Prepared[]) => void };
/** The receipts of a movement: from the camera, the gallery or a computer. A photo is reviewed before it is used. */
export function Receipts({ title = 'Comprobante', files, disabled, onChange }: Props) {
  const id = useId();
  /** The photo as it will be uploaded, smaller and without hidden data, and its address in this phone. */
  const [reviewed, setReviewed] = useState<{ photo: Prepared; address: string }>();
  useEffect(() => () => { if (reviewed) URL.revokeObjectURL(reviewed.address); }, [reviewed]);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function pick(file: File) {
    setBusy(true);
    setProblem(undefined);
    try {
      const ready = await prepareFile(file);
      if (isImage(ready)) setReviewed({ photo: ready, address: URL.createObjectURL(new Blob([ready.bytes], { type: ready.type })) }); else onChange([...files, ready]);
    } catch (error) {
      setProblem(error instanceof FileProblem ? error.message : 'No pudimos abrir este archivo. Intenta con otro.');
    }
    setBusy(false);
  }
  const isFull = files.length >= most;
  function drop(event: DragEvent) {
    event.preventDefault();
    if (disabled || busy || isFull) return;
    const [file, ...others] = event.dataTransfer.files;
    if (others.length > 0) setProblem('Arrastra un archivo a la vez.'); else if (file) void pick(file);
  }
  const input = (name: string, props: { accept: string; capture?: 'environment' }) => (
    // Emptied after each choice, so the same file can be tried again.
    <input id={`${id}-${name}`} type="file" {...props} disabled={disabled || busy || isFull} onChange={({ target }) => { const file = target.files?.[0]; target.value = ''; if (file) void pick(file); }} />
  );
  return (
    <section className="cc-drop" onDragOver={(event) => event.preventDefault()} onDrop={drop} aria-label={title === 'Comprobante' ? 'Comprobantes' : title}>
      <strong>{title} (opcional)</strong>
      {files.length > 0 && (
        <ul className="cc-files">
          {files.map((file, place) => (
            <li key={place}>
              <Icon name={isImage(file) ? 'receipt' : 'file'} />
              <span className="cc-grow">{file.name}</span>
              <Button variant="tertiary" disabled={disabled} aria-label={`Quitar ${file.name}`} onClick={() => onChange(files.filter((one) => one !== file))}>Quitar</Button>
            </li>
          ))}
        </ul>
      )}
      <p className="cc-only-desktop">Arrastra un archivo aquí o elígelo.</p>
      <div className="cc-row">
        <div className="cc-only-phone">
          {input('camera', { accept: 'image/*', capture: 'environment' })}
          <label htmlFor={`${id}-camera`} className="cc-btn cc-btn--secondary">Tomar foto</label>
        </div>
        <div>
          {input('file', { accept: 'image/*,application/pdf,.xml,text/xml,application/xml' })}
          <label htmlFor={`${id}-file`} className="cc-btn cc-btn--secondary">Elegir archivo</label>
        </div>
      </div>
      <p className="cc-note" role="status">{busy ? 'Preparando el archivo…' : isFull ? `Puedes agregar hasta ${most}.` : 'Foto, PDF o XML de la factura, de hasta 10 MB.'}</p>
      {problem && <Alert tone="error">{problem}</Alert>}
      {reviewed && (
        <Sheet open title="Revisar foto" onClose={() => setReviewed(undefined)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- it only exists in this phone */}
          <img className="cc-photo" src={reviewed.address} alt="Vista previa" />
          <Alert tone="info">Se comprime antes de subir para gastar menos datos.</Alert>
          <div className="cc-row">
            <Button variant="secondary" onClick={() => setReviewed(undefined)}>Repetir</Button>
            <Button onClick={() => { onChange([...files, reviewed.photo]); setReviewed(undefined); }}>Usar foto</Button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
