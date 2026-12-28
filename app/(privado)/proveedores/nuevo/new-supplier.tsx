'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { SupplierForm } from '../supplier-form';

export function NewSupplier() {
  const router = useRouter();
  return (
    <Screen title="Nuevo proveedor" back="/proveedores" needs="supplier.create">
      <SupplierForm action="Guardar proveedor" onDone={({ id }) => router.replace(`/proveedores/${id}`)} />
    </Screen>
  );
}
