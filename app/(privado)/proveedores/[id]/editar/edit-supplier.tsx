'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { type Supplier, SupplierForm } from '../../supplier-form';

export function EditSupplier({ id }: { id: string }) {
  const router = useRouter();
  const { status, data, reload } = useLoad<Supplier>(`/api/suppliers/${id}`);
  return (
    <Screen title="Editar proveedor" subtitle={data?.name} back={`/proveedores/${id}`} needs="supplier.update">
      {status === undefined && !data && <LoadingList label="Cargando al proveedor" />}
      {status === 404 && <Message title="No encontramos este proveedor" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !data && <LoadProblem status={status} title="No pudimos cargar a este proveedor" onRetry={reload} />}
      {data && <SupplierForm key={data.version} supplier={data} action="Guardar cambios" onReload={reload} onDone={() => router.replace(`/proveedores/${id}`)} />}
    </Screen>
  );
}
