'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { ToolForm } from '../tool-form';

/** Its photos are added in its own screen, once it exists. */
export function NewTool() {
  const router = useRouter();
  return <Screen title="Agregar herramienta" back="/inventario/herramienta" needs="inventory.adjust"><ToolForm onDone={(id) => router.replace(`/inventario/herramienta/${id}`)} /></Screen>;
}
