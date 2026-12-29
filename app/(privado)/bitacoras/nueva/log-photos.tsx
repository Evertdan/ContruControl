'use client';
import { useEffect, useId, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { maxPhotos } from '@/core/daily-logs/domain/daily-log';
import { currentPlace, FileProblem, prepareFile, type Prepared } from '@/lib/offline/photos';

type Props = { files: Prepared[]; disabled?: boolean; onChange: (files: Prepared[]) => void };
/** The photos of a day, from the camera or several at once from the gallery. They are saved with the log. */
export function LogPhotos({ files, disabled, onChange }: Props) {
  const id = useId();
  const [withPlace, setWithPlace] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const isFull = files.length >= maxPhotos;
  async function pick(chosen: File[], isCamera: boolean) {
    setBusy(true);
    setProblem(undefined);
    const ready: Prepared[] = [];
    try {
      if (files.length + chosen.length > maxPhotos) throw new FileProblem(`Una bitácora admite hasta ${maxPhotos} fotos.`);
      // One by one: several large photos together may not fit in the memory of the phone.
      for (const file of chosen) {
        const one = await prepareFile(file);
        if (!one.type.startsWith('image/')) throw new FileProblem('Aquí solo se admiten fotos.');
        ready.push({ ...one, ...(isCamera && withPlace && (await currentPlace())) });
      }
    } catch (error) {
      setProblem(error instanceof FileProblem ? error.message : 'No pudimos abrir esta foto. Intenta con otra.');
    }
    if (ready.length > 0) onChange([...files, ...ready]);
    setBusy(false);
  }
  const input = (name: string, props: { multiple?: boolean; capture?: 'environment' }) => (
    // Emptied after each choice, so the same photo can be tried again.
    <input id={`${id}-${name}`} type="file" accept="image/*" {...props} disabled={disabled || busy || isFull} onChange={({ target }) => { const chosen = [...(target.files ?? [])]; target.value = ''; if (chosen.length > 0) void pick(chosen, name === 'camera'); }} />
  );
  return (
    <section className="cc-drop" aria-label="Fotos">
      <strong>Fotos (opcional)</strong>
      {files.length > 0 && <ul className="cc-photos">{files.map((file, place) => <li key={place}><Thumb file={file} label={`Foto ${place + 1}`} /><Button variant="tertiary" disabled={disabled} aria-label={`Quitar foto ${place + 1}`} onClick={() => onChange(files.filter((one) => one !== file))}>Quitar</Button></li>)}</ul>}
      <div className="cc-row">
        <div className="cc-only-phone">
          {input('camera', { capture: 'environment' })}
          <label htmlFor={`${id}-camera`} className="cc-btn cc-btn--secondary">Tomar foto</label>
        </div>
        <div>
          {input('gallery', { multiple: true })}
          <label htmlFor={`${id}-gallery`} className="cc-btn cc-btn--secondary">Elegir fotos</label>
        </div>
      </div>
      <label className="cc-choice cc-only-phone"><span><input type="checkbox" checked={withPlace} onChange={(event) => setWithPlace(event.target.checked)} /> Guardar el lugar de las fotos que tome</span></label>
      <p className="cc-note" role="status">{busy ? 'Preparando las fotos…' : isFull ? `Puedes agregar hasta ${maxPhotos}.` : 'Se comprimen antes de subir para gastar menos datos.'}</p>
      {problem && <Alert tone="error">{problem}</Alert>}
    </section>
  );
}

function Thumb({ file, label }: { file: Prepared; label: string }) {
  const address = useMemo(() => URL.createObjectURL(new Blob([file.bytes], { type: file.type })), [file]);
  useEffect(() => () => URL.revokeObjectURL(address), [address]);
  // eslint-disable-next-line @next/next/no-img-element -- it only exists in this phone
  return <img src={address} alt={label} />;
}
