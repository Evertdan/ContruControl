'use client';
import { type FormEvent, useState } from 'react';
import { PickPhotos } from '@/components/files/pick-photos';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { closeProblem, type Entry, maxEntries, maxPhotos, type Weather, weathers } from '@/core/daily-logs/domain/daily-log';
import { captureClosing } from '@/lib/offline/close-log';
import { addLogPhotos, captureLog, LogProblem, type LogOf, type ShownLog } from '@/lib/offline/daily-logs';
import { FileProblem, type Prepared } from '@/lib/offline/photos';
import { entryDetail, type Kind, kinds } from '../entry-names';
import { EntrySheet } from './entry-sheet';

/** The capture that waits in the queue, if something besides the photos changed. */
export type Saved = { id?: string; photos: number };
/** At the end of the form on a computer, and at the bottom of the screen on a phone. */
export const SaveButtons = ({ busy }: { busy?: boolean }) => (
  <>
    <Button type="submit" form="log" variant="secondary" disabled={busy}>Guardar</Button>
    <Button type="submit" form="log" name="then" value="close" disabled={busy}>Cerrar día</Button>
  </>
);

type Props = { log: LogOf; shown: ShownLog; onSaved: (saved: Saved) => void; onClosed: () => void };
/** Only what this person touched is saved: the rest follows what arrives from others. */
export function LogForm({ log, shown, onSaved, onClosed }: Props) {
  const { store, syncNow } = useOffline();
  const [weather, setWeather] = useState<Weather>();
  const [people, setPeople] = useState<string>();
  const [touched, setTouched] = useState<Entry[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [files, setFiles] = useState<Prepared[]>([]);
  const [open, setOpen] = useState<{ kind: Kind; entry?: Entry }>();
  const [failure, setFailure] = useState<string>();
  const [isClosing, setIsClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const entries: ShownLog['entries'] = [
    ...shown.entries.filter(({ id }) => !removed.includes(id)).map((one) => ({ ...one, ...touched.find(({ id }) => id === one.id) })),
    ...touched.filter(({ id }) => !shown.entries.some((one) => one.id === id)),
  ];
  const chosen = weather ?? shown.weather;
  const present = people ?? String(shown.workers_present ?? shown.present);
  const hint = present === String(shown.present) && shown.present > 0 ? 'Tomado del pase de lista.' : shown.present > 0 ? `El pase de lista dice ${shown.present}.` : 'Aún no hay pase de lista de ese día.';
  function keep(entry: Entry) {
    setTouched((all) => (all.some(({ id }) => id === entry.id) ? all.map((one) => (one.id === entry.id ? entry : one)) : [...all, entry]));
    setFailure(undefined);
    setOpen(undefined);
  }
  function remove({ id }: Entry) {
    setTouched((all) => all.filter((one) => one.id !== id));
    if (shown.entries.some((one) => one.id === id)) setRemoved((all) => [...all, id]);
    setOpen(undefined);
  }
  const isSame = shown.id !== null && !weather && people === undefined && touched.length + removed.length === 0;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!chosen) return setFailure('Elige el clima del día.');
    if (!/^\d{1,4}$/.test(present.trim())) return setFailure('Escribe cuántas personas hay en obra.');
    if (((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'close') {
      const problem = closeProblem(entries);
      setFailure(problem);
      return setIsClosing(!problem);
    }
    if (isSame && files.length === 0) return setFailure('No has cambiado nada todavía.');
    void save(false);
  }
  /** What is written is saved first, so that the closing takes it along. */
  async function save(withClosing: boolean) {
    if (!store) return;
    setBusy(true);
    try {
      const id = isSame ? undefined : await captureLog(store, log, { ...(weather && { weather }), ...(people !== undefined && { workers_present: Number(people) }), entries: touched, removed });
      if (files.length > 0) await addLogPhotos(store, log, files);
      if (withClosing) await captureClosing(store, log);
      syncNow();
      if (withClosing) return onClosed();
      onSaved({ id, photos: files.length });
    } catch (error) {
      setFailure(error instanceof LogProblem || error instanceof FileProblem ? error.message : 'No pudimos guardar la bitácora en este dispositivo. Libera espacio e intenta de nuevo.');
      setIsClosing(false);
      setBusy(false);
    }
  }
  return (
    <>
      <form id="log" className="cc-form" onSubmit={submit} noValidate>
        {failure && <Alert tone="error">{failure}</Alert>}
        <fieldset className="cc-choices">
          <legend>Clima</legend>
          <div className="cc-options">
            {Object.entries(weathers).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="weather" checked={chosen === value} onChange={() => { setWeather(value as Weather); setFailure(undefined); }} />{label}</label>)}
          </div>
        </fieldset>
        <TextField label="Personas en obra" inputMode="numeric" value={present} hint={hint} onChange={(event) => setPeople(event.target.value)} />
        {(Object.keys(kinds) as Kind[]).map((kind) => {
          const own = entries.filter((one) => one.kind === kind);
          return (
            <section key={kind} className="cc-card cc-section" aria-labelledby={`log-${kind}`}>
              <h2 id={`log-${kind}`}>{kinds[kind].title}</h2>
              {own.length > 0 && (
                <ul className="cc-files">
                  {own.map((one) => (
                    <li key={one.id}>
                      <div className="cc-grow"><strong>{one.description}</strong><span className="cc-note cc-block">{[entryDetail(one), one.author].filter(Boolean).join(' · ')}</span></div>
                      <Button variant="tertiary" aria-label={`Cambiar ${one.description}`} onClick={() => setOpen({ kind, entry: one })}>Cambiar</Button>
                    </li>
                  ))}
                </ul>
              )}
              <Button variant="secondary" disabled={entries.length >= maxEntries} onClick={() => setOpen({ kind })}><Icon name="add" />{kinds[kind].add}</Button>
            </section>
          );
        })}
        <PickPhotos opener="Agregar fotos" most={maxPhotos} files={files} disabled={busy} onChange={(chosen) => { setFiles(chosen); setFailure(undefined); }} />
        <div className="cc-row cc-only-desktop"><SaveButtons busy={busy} /></div>
      </form>
      <ConfirmDialog open={isClosing} busy={busy} danger={false} title="Cerrar el día" confirm="Cerrar día" onClose={() => setIsClosing(false)} onConfirm={() => void save(true)}>
        <p>Queda con tu nombre, la hora y su folio. Después ya no se puede cambiar, solo aclarar con notas.</p>
      </ConfirmDialog>
      {open && <EntrySheet {...open} onSave={keep} onRemove={open.entry && (() => remove(open.entry!))} onClose={() => setOpen(undefined)} />}
    </>
  );
}
