'use client';
import { type ReactNode, useEffect, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { LoadingList, StatePanel } from '@/components/ui/states';
import type { Draft } from '@/core/quotes/domain/draft';
import { dropDraft, readDraft } from '@/lib/offline/drafts';

export type KeptQuote = { draft: Draft; taxRate: string };
type Props = { place: string; back: string; /** With what was left on this phone. */ resume: (kept: KeptQuote) => ReactNode; children: ReactNode };

/** Offers the quote that was left unsaved on this phone, before starting another or reading the saved one. */
export function Kept({ place, back, resume, children }: Props) {
  const { userId, organization: { id: organizationId } } = useMember();
  const [kept, setKept] = useState<KeptQuote | null>();
  const [isResumed, setIsResumed] = useState(false);
  useEffect(() => { readDraft<KeptQuote>({ userId, organizationId }, place).then(setKept, () => setKept(null)); }, [userId, organizationId, place]);
  if (kept === null) return children;
  if (kept && isResumed) return resume(kept);
  async function discard() {
    await dropDraft({ userId, organizationId }, place).catch(() => {});
    setKept(null);
  }
  return (
    <Screen title="Cotización" back={back} needs="quote.create">
      {!kept ? <LoadingList label="Buscando lo que dejaste sin guardar" /> : (
        <StatePanel icon="file" title="Tienes cambios sin guardar" detail={`${kept.draft.project_name || 'Una cotización sin nombre'}${kept.draft.client ? `, para ${kept.draft.client.name}` : ''}. Están solo en este dispositivo.`}>
          <Button onClick={() => setIsResumed(true)}>Seguir con esos cambios</Button>
          <Button variant="secondary" onClick={() => void discard()}>Descartarlos</Button>
        </StatePanel>
      )}
    </Screen>
  );
}
