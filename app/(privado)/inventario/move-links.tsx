'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { permissions } from '@/core/shared/permissions';

/** The ways to move material, for who can. From a material, it is already chosen. */
export function MoveLinks({ material }: { material?: string }) {
  if (!permissions['inventory.move'][useMember().organization.role]) return null;
  const end = material ? `?material=${material}` : '';
  return (
    <div className="cc-row">
      <Link className="cc-btn cc-btn--primary" href={`/inventario/usar${end}`}>Usar</Link>
      <Link className="cc-btn cc-btn--secondary" href={`/inventario/trasladar${end}`}>Trasladar</Link>
    </div>
  );
}
