'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { ClientForm } from '../client-form';

/** On a phone it is a screen; a desktop also has it in a panel of the list. */
export function NewClient() {
  const router = useRouter();
  return (
    <Screen title="Nuevo cliente" back="/clientes" needs="client.write" footer={<Button type="submit" form="client">Guardar cliente</Button>}>
      <ClientForm id="client" onDone={() => router.replace('/clientes')} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cliente</Button>} />
    </Screen>
  );
}
