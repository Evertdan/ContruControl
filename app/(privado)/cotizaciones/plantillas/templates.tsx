'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { CatalogTabs } from '../catalog-tabs';
import { TemplatePicture } from './template-picture';

type Listed = { id: string; name: string; concepts: number; by_m2: boolean; by_level: boolean };
const summary = ({ concepts, by_m2, by_level }: Listed) => {
  const depends = [by_m2 && 'm²', by_level && 'nivel'].filter(Boolean).join(' y ');
  return `${concepts === 1 ? '1 concepto' : `${concepts} conceptos`} · ${depends ? `por ${depends}` : 'cantidades fijas'}`;
};

export function Templates() {
  const { organization } = useMember();
  const [isArchived, setIsArchived] = useState(false);
  const { status, rows, reload, next } = useList<Listed>('/api/quote-templates', { archived: isArchived ? 'true' : '' });
  const add = Boolean(permissions['concept.write'][organization.role]) && <Link className="cc-btn cc-btn--primary" href="/cotizaciones/plantillas/nueva"><Icon name="add" />Crear plantilla</Link>;
  return (
    <Screen title="Plantillas" subtitle="Para cotizar más rápido" back="/cotizaciones" needs="concept.read" footer={add} action={add}>
      <CatalogTabs />
      <label className="cc-check"><input type="checkbox" checked={isArchived} onChange={(event) => setIsArchived(event.target.checked)} />Ver las archivadas</label>
      {status === undefined && <LoadingList label="Cargando tus plantillas" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus plantillas" onRetry={reload} />}
      {rows?.length === 0 && (isArchived ? <Message title="No hay plantillas archivadas" detail="Las que archives aparecerán aquí." /> : <Message title="Aún no tienes plantillas" detail="Reúne los conceptos de un tipo de obra y cotízalo en minutos." />)}
      {rows && rows.length > 0 && (
        <ul className="cc-cards" aria-label="Plantillas">
          {rows.map((one) => (
            <li key={one.id}>
              <Link href={`/cotizaciones/plantillas/${one.id}`}>
                <TemplatePicture name={one.name} />
                <strong>{one.name}</strong>
                <span className="cc-note">{summary(one)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore {...next} />
    </Screen>
  );
}
