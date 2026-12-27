'use client';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { StatePanel } from '@/components/ui/states';

/** What a person sees when a screen fails. The server already recorded the error: see instrumentation.ts. */
export default function ScreenError({ retry }: { retry: () => void }) {
  return (
    <main className="cc-page">
      <StatePanel icon="warning" tone="error" title="No pudimos cargar esta pantalla" detail="Revisa tu conexión e inténtalo otra vez.">
        <Button onClick={retry}><Icon name="sync" />Reintentar</Button>
      </StatePanel>
    </main>
  );
}
