'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Icon } from '@/components/ui/icon';
import { permissions } from '@/core/shared/permissions';

/**
 * The ways to move material, for who can. From a material, it is already chosen; from the list, a new one can be added.
 * On a desktop the list splits them: `title` goes beside its title, and `use` stays below.
 */
export function MoveLinks({ material, part }: { material?: string; part?: 'title' | 'use' }) {
  const { organization: { role } } = useMember();
  const [canMove, canAdd] = [permissions['inventory.move'][role], !material && permissions['material.write'][role]];
  if (!canMove && (!canAdd || part === 'use')) return null;
  const end = material ? `?material=${material}` : '';
  const isTitle = part === 'title';
  const links = (
    <>
      {canMove && !isTitle && <Link className="cc-btn cc-btn--primary" href={`/inventario/usar${end}`}>Usar</Link>}
      {canMove && part !== 'use' && <Link className="cc-btn cc-btn--secondary" href={`/inventario/trasladar${end}`}>{isTitle && <Icon name="truck" />}Trasladar</Link>}
      {canAdd && part !== 'use' && <Link className={`cc-btn cc-btn--${isTitle ? 'primary' : 'secondary'}`} href="/inventario/nuevo">{isTitle ? <><Icon name="add" />Agregar</> : 'Agregar material'}</Link>}
    </>
  );
  return isTitle ? links : <div className="cc-row">{links}</div>;
}
