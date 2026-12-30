'use client';
import Link from 'next/link';
import { Screen } from '@/components/navigation/screen';
import { LogList } from '../../../bitacoras/log-list';
import { ProjectTabs } from '../project-tabs';
import { useProjectHeader } from '../use-project-header';

export function ProjectLogs({ id }: { id: string }) {
  const { name, place, changeStatus, change } = useProjectHeader(id);
  return (
    <Screen title={name ?? 'Obra'} subtitle={place} back={`/proyectos/${id}`} needs="daily_log.read" action={<>{changeStatus}<Link className="cc-btn cc-btn--secondary" href="/bitacoras">Todas las bitácoras</Link></>}>
      <ProjectTabs id={id} />
      {change}
      <LogList projectId={id} isCards />
    </Screen>
  );
}
