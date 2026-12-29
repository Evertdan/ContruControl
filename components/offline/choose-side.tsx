'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useState } from 'react';
import type { LocalStore } from '@/lib/offline/store';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { useOffline } from './sync';

export type Side = { label: string; detail?: string; who: string };
export type Choices = Record<string, 'mine' | 'theirs'>;
type Props = {
  /** The id of the form, for the button of the phone. */
  form: string; intro: string; question: string; note?: string; missing: string;
  differences: { key: string; title: string; mine: Side; theirs: Side }[];
  decide: (store: LocalStore, choices: Choices) => Promise<unknown>; children: ReactNode;
};

/** The same data saved by two people: this person chooses one for each difference, and it is sent again. */
export function ChooseSide({ form, intro, question, note, missing, differences, decide, children }: Props) {
  const router = useRouter();
  const { store, syncNow } = useOffline();
  const [choices, setChoices] = useState<Choices>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (differences.some(({ key }) => !choices[key])) return setFailure(missing);
    setBusy(true);
    try {
      await decide(store!, choices);
      syncNow();
      router.replace('/pendientes');
    } catch {
      setFailure('No pudimos guardar tu decisión en este dispositivo. Intenta de nuevo.');
      setBusy(false);
    }
  }
  return (
    <form id={form} className="cc-form" onSubmit={submit} noValidate>
      {differences.length > 0 && <Alert tone="warning">{intro}</Alert>}
      {failure && <Alert tone="error">{failure}</Alert>}
      {differences.map(({ key, title, ...sides }) => (
        <section key={key} className="cc-card">
          <h2>{title}</h2>
          {note && differences.length === 1 && <p className="cc-note">{note}</p>}
          <fieldset className="cc-choices">
            <legend>{question}</legend>
            <div className="cc-options">
              {(['mine', 'theirs'] as const).map((side) => (
                <label key={side} className="cc-choice">
                  <input type="radio" name={key} checked={choices[key] === side} onChange={() => { setFailure(undefined); setChoices((all) => ({ ...all, [key]: side })); }} />
                  <span><strong>{sides[side].label}</strong>{sides[side].detail && <span className="cc-block">{sides[side].detail}</span>}<span className="cc-note cc-block">{sides[side].who}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>
      ))}
      <section className="cc-card">{children}</section>
      <Button type="submit" busy={busy} className="cc-desktop-action">Guardar decisión</Button>
    </form>
  );
}
