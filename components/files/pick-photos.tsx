'use client';
import { useEffect, useId, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { currentPlace, FileProblem, prepareFile, type Prepared } from '@/lib/offline/photos';

type Props = { /** How many fit. */ most: number; files: Prepared[]; disabled?: boolean; /** On a phone, the button that asks where they come from. Inside a panel there is no room for another. */ opener?: string; onChange: (files: Prepared[]) => void };
/** Any file, so a phone opens its folders and not the gallery again; what is not a photo is explained. */
const sources = [
  { name: 'camera-asked', title: 'Tomar foto', detail: 'Abre la cámara', icon: 'camera', tone: 'primary', capture: 'environment' },
  { name: 'gallery-asked', title: 'Elegir de la galería', detail: undefined, icon: 'file', tone: 'neutral', multiple: true },
  { name: 'file-asked', title: 'Elegir un archivo', detail: 'JPG, PNG o WebP', icon: 'file', tone: 'neutral', accept: '*/*' },
] as const;

/** Photos from the camera, or several at once from the gallery. The screen that uses it saves them. */
export function PickPhotos({ most, files, disabled, opener, onChange }: Props) {
  const id = useId();
  const [withPlace, setWithPlace] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const left = most - files.length;
  const isFull = left <= 0;
  async function pick(chosen: File[], isCamera: boolean) {
    setBusy(true);
    setProblem(undefined);
    const ready: Prepared[] = [];
    try {
      if (files.length + chosen.length > most) throw new FileProblem(`Se admiten hasta ${most} fotos.`);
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
  const input = (name: string, props: { multiple?: boolean; capture?: 'environment'; accept?: string }) => (
    // Emptied after each choice, so the same photo can be tried again.
    <input id={`${id}-${name}`} type="file" accept="image/*" {...props} disabled={disabled || busy || isFull} onChange={({ target }) => { const chosen = [...(target.files ?? [])]; target.value = ''; setIsAsking(false); if (chosen.length > 0) void pick(chosen, name.startsWith('camera')); }} />
  );
  const placeChoice = <label className="cc-choice"><span><input type="checkbox" checked={withPlace} onChange={(event) => setWithPlace(event.target.checked)} /> Guardar el lugar de las fotos que tome</span></label>;
  return (
    <section className={opener ? 'cc-drop cc-drop--asks' : 'cc-drop'} aria-label="Fotos">
      {opener && (
        <div className="cc-only-phone cc-drop__opener">
          <button type="button" className="cc-btn" disabled={disabled || busy || isFull} onClick={() => setIsAsking(true)}><Icon name="camera" size={24} />{opener}</button>
          {isAsking && (
            <Sheet open title="Agregar foto" onClose={() => setIsAsking(false)}>
              <ul className="cc-links cc-sources">
                {sources.map(({ name, title, detail, icon, tone, ...props }) => (
                  <li key={name}>
                    {input(name, props)}
                    <label htmlFor={`${id}-${name}`} className="cc-links__still"><span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} size={24} /></span><span><strong>{title}</strong><span className="cc-note cc-block">{detail ?? (left === 1 ? 'Una más' : `Hasta ${left} fotos`)}</span></span><Icon name="chevron" /></label>
                  </li>
                ))}
              </ul>
              {placeChoice}
            </Sheet>
          )}
        </div>
      )}
      <strong className={opener && 'cc-only-desktop'}>Fotos</strong>
      {files.length > 0 && <ul className="cc-photos">{files.map((file, place) => <li key={place}><Thumb file={file} label={`Foto ${place + 1}`} /><Button variant="tertiary" disabled={disabled} aria-label={`Quitar foto ${place + 1}`} onClick={() => onChange(files.filter((one) => one !== file))}>Quitar</Button></li>)}</ul>}
      <div className={opener ? 'cc-only-desktop' : undefined}>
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
      </div>
      {!opener && <div className="cc-only-phone">{placeChoice}</div>}
      <p className="cc-note" role="status">{busy ? 'Preparando las fotos…' : isFull ? `Puedes agregar hasta ${most}.` : 'Se comprimen antes de subir para gastar menos datos.'}</p>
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
