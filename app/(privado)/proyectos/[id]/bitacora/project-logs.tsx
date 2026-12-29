'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { LogList } from '../../../bitacoras/log-list';
import { ChangeStatus, targetsOf } from '../change-status';
import type { ProjectStatus } from '../../project-status';
import { ProjectTabs } from '../project-tabs';

type Project = { id: string; name: string; status: ProjectStatus; client_name?: string; location?: string };

export function ProjectLogs({ id }: { id: string }) {
  const { organization } = useMember();
  const { data: project, reload } = useLoad<Project>(`/api/projects/${id}`);
  const [isChanging, setIsChanging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const isAdmin = organization.role === 'admin';
  const canChange = project && permissions['project.update'][organization.role] && targetsOf(project.status, isAdmin).length > 0;
  const actions = (
    <>
      {canChange && <Button variant="secondary" onClick={() => { setNotice(undefined); setIsChanging(true); }}>Cambiar estado</Button>}
      <Link className="cc-btn cc-btn--secondary" href="/bitacoras">Todas las bitácoras</Link>
    </>
  );
  return (
    <Screen title={project?.name ?? 'Obra'} subtitle={project && [project.client_name, project.location].filter(Boolean).join(' · ')} back={`/proyectos/${id}`} needs="daily_log.read" action={actions}>
      <ProjectTabs id={id} />
      {notice && <Alert tone="success">{notice}</Alert>}
      {isChanging && project && <ChangeStatus project={project} isAdmin={isAdmin} onClose={() => setIsChanging(false)} onDone={(text) => { setIsChanging(false); setNotice(text); reload(); }} />}
      <LogList projectId={id} isCards />
    </Screen>
  );
}
