'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { EquipmentForm } from '../equipment-form';

export function NewEquipment() {
  const router = useRouter();
  return <Screen title="Nuevo equipo" back="/equipos" needs="equipment.write"><EquipmentForm onDone={(id) => router.replace(`/equipos/${id}`)} /></Screen>;
}
