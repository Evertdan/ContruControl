'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Icon } from '@/components/ui/icon';
import { permissions } from '@/core/shared/permissions';

/**
 * The ways to move material, for who can. From a material, it is already chosen; from the list, a new one can be added.
 * On a desktop the list splits them: `title` goes beside its title, and `use` stays below.
 * Under the list of a phone the two moves share a row and adding takes the next one.
 */
export function MoveLinks({ material, part }: { material?: string; part?: 'title' | 'use' }) {
  const { organization: { role } } = useMember();
  const [canMove, canAdd] = [permissions['inventory.move'][role], !material && permissions['material.write'][role]];
  if (!canMove && (!canAdd || part === 'use')) return null;
  const end = material ? `?material=${material}` : '';
  const isTitle = part === 'title';
  const isUnderList = !part && !material;
  const links = (
    <>
      {canMove && !isTitle && <Link className={`cc-btn cc-btn--${isUnderList ? 'secondary' : 'primary'}`} href={`/inventario/usar${end}`}>{isUnderList && <Icon name="minus" />}Usar</Link>}
      {canMove && part !== 'use' && <Link className="cc-btn cc-btn--secondary" href={`/inventario/trasladar${end}`}>{(isTitle || isUnderList) && <Icon name="truck" />}Trasladar</Link>}
      {canAdd && part !== 'use' && <Link className={`cc-btn cc-btn--${isTitle ? 'primary' : 'secondary'}`} href="/inventario/nuevo">{isTitle ? <><Icon name="add" />Agregar</> : <>{isUnderList && <Icon name="add" />}Agregar material</>}</Link>}
    </>
  );
  return isTitle ? links : <div className={isUnderList ? 'cc-moves' : 'cc-row'}>{links}</div>;
}
