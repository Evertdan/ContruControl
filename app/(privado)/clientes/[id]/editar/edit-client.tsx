'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { type Client, ClientForm } from '../../client-form';

export function EditClient({ id }: { id: string }) {
  const router = useRouter();
  const { status, data: client, reload } = useLoad<Client>(`/api/clients/${id}`);
  return (
    <Screen title="Editar cliente" subtitle={client?.name} back={`/clientes/${id}`} needs="client.write" footer={client && <Button type="submit" form="client">Guardar cambios</Button>}>
      {status === undefined && <LoadingList label="Cargando al cliente" />}
      {status === 404 && <Message title="No encontramos este cliente" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !client && <LoadProblem status={status} title="No pudimos cargar a este cliente" onRetry={reload} />}
      {client && <ClientForm key={client.version} id="client" client={client} onReload={reload} onDone={() => router.replace(`/clientes/${id}`)} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cambios</Button>} />}
    </Screen>
  );
}
