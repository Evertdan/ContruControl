import { roleNames } from '@/components/navigation/modules';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/ui/table';
import { roleTable, type Reach } from '@/core/access/domain/role-table';
import type { Role } from '@/core/shared/permissions';

const order: Role[] = ['admin', 'manager', 'resident', 'accountant'];
const show = (reach: Reach) => (typeof reach === 'string' ? reach : <Badge tone={reach ? 'success' : 'neutral'} icon={reach ? 'check' : 'close'}>{reach ? 'Sí' : 'No'}</Badge>);

export function RoleTable({ limit }: { limit: number }) {
  return (
    <section className="cc-card">
      <DataTable
        caption="Qué puede hacer cada rol" rows={roleTable(limit)} rowKey={({ label }) => label} empty={null}
        columns={[{ key: 'label', header: 'Acción', cell: ({ label }) => <strong>{label}</strong> }, ...order.map((role) => ({ key: role, header: roleNames[role], cell: ({ reach }: ReturnType<typeof roleTable>[number]) => show(reach[role]) }))]}
      />
    </section>
  );
}
