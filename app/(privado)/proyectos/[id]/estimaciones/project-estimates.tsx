'use client';
import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { EstimateList } from '../../../estimaciones/estimate-list';
import { ProjectTabs } from '../project-tabs';

export function ProjectEstimates({ id }: { id: string }) {
  const project = useLoad<{ name: string; status: string }>(`/api/projects/${id}`).data;
  const canCreate = Boolean(permissions['estimate.create'][useMember().organization.role]) && project?.status === 'active';
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href={`/estimaciones/nueva?obra=${id}`}><Icon name="add" />Nueva estimación</Link>;
  return (
    <Screen title={project?.name ?? 'Obra'} back={`/proyectos/${id}`} needs="estimate.read" action={add}>
      <ProjectTabs id={id} />
      <EstimateList projectId={id} />
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
