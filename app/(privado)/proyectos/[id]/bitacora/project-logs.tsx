'use client';
import { Screen } from '@/components/navigation/screen';
import { useLoad } from '@/components/use-load';
import { LogList } from '../../../bitacoras/log-list';
import { ProjectTabs } from '../project-tabs';

export function ProjectLogs({ id }: { id: string }) {
  const project = useLoad<{ name: string }>(`/api/projects/${id}`).data;
  return (
    <Screen title={project?.name ?? 'Obra'} back={`/proyectos/${id}`} needs="daily_log.read">
      <ProjectTabs id={id} />
      <LogList projectId={id} />
    </Screen>
  );
}
