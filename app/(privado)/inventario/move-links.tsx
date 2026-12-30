'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { permissions } from '@/core/shared/permissions';

/** The ways to move material, for who can. From a material, it is already chosen; from the list, a new one can be added. */
export function MoveLinks({ material }: { material?: string }) {
  const { organization: { role } } = useMember();
  const [canMove, canAdd] = [permissions['inventory.move'][role], !material && permissions['material.write'][role]];
  if (!canMove && !canAdd) return null;
  const end = material ? `?material=${material}` : '';
  return (
    <div className="cc-row">
      {canMove && <Link className="cc-btn cc-btn--primary" href={`/inventario/usar${end}`}>Usar</Link>}
      {canMove && <Link className="cc-btn cc-btn--secondary" href={`/inventario/trasladar${end}`}>Trasladar</Link>}
      {canAdd && <Link className="cc-btn cc-btn--secondary" href="/inventario/nuevo">Agregar material</Link>}
    </div>
  );
}
