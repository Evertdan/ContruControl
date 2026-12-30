'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { ToolForm } from '../tool-form';

/** Its photos are added in its own screen, once it exists. */
export function NewTool() {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);
  return (
    <Screen title="Agregar herramienta" back="/inventario/herramienta" needs="inventory.adjust" footer={<Button type="submit" form="tool" busy={isBusy}>Guardar herramienta</Button>}>
      <ToolForm formId="tool" onBusy={setIsBusy} onDone={(id) => router.replace(`/inventario/herramienta/${id}`)} />
    </Screen>
  );
}
