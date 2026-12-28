'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import type { Equipment } from '../../equipment';
import { EquipmentForm } from '../../equipment-form';

export function EditEquipment({ id }: { id: string }) {
  const router = useRouter();
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  return (
    <Screen title="Editar equipo" subtitle={one?.name} back={`/equipos/${id}`} needs="equipment.write">
      {status === undefined && !one && <LoadingList label="Cargando el equipo" />}
      {status === 404 && <Message title="No encontramos este equipo" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar el equipo" onRetry={reload} />}
      {one && <EquipmentForm key={one.version} equipment={one} onDone={() => router.push(`/equipos/${id}`)} onReload={reload} />}
    </Screen>
  );
}
