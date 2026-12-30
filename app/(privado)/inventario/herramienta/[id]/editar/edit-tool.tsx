'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import type { WholeTool } from '../../tool';
import { ToolForm } from '../../tool-form';

export function EditTool({ id }: { id: string }) {
  const router = useRouter();
  const { status, data: tool, reload } = useLoad<WholeTool>(`/api/assets/${id}`);
  const place = `/inventario/herramienta/${id}`;
  return (
    <Screen title="Editar herramienta" subtitle={tool?.code} back={place} needs="inventory.adjust">
      {status === undefined && !tool && <LoadingList label="Cargando la herramienta" />}
      {status === 404 && <Message title="No encontramos esta herramienta" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !tool && <LoadProblem status={status} title="No pudimos cargar la herramienta" onRetry={reload} />}
      {tool && <ToolForm key={tool.version} tool={tool} onDone={() => router.push(place)} onReload={reload} />}
    </Screen>
  );
}
