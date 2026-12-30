'use client';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import type { ProjectStatus } from '../project-status';
import { ChangeStatus, targetsOf } from './change-status';

type Project = { id: string; name: string; status: ProjectStatus; client_name?: string; location?: string };

/** What the tabs of a project share: whose it is and where, and how to change its status. */
export function useProjectHeader(id: string) {
  const { role } = useMember().organization;
  const { data: project, reload } = useLoad<Project>(`/api/projects/${id}`);
  const [isChanging, setIsChanging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const isAdmin = role === 'admin';
  const canChange = project && permissions['project.update'][role] && targetsOf(project.status, isAdmin).length > 0;
  return {
    name: project?.name,
    place: [project?.client_name, project?.location].filter(Boolean).join(' · '),
    changeStatus: canChange && <Button variant="secondary" onClick={() => { setNotice(undefined); setIsChanging(true); }}>Cambiar estado</Button>,
    /** The notice and the sheet of that change, inside the screen. */
    change: (
      <>
        {notice && <Alert tone="success">{notice}</Alert>}
        {isChanging && project && <ChangeStatus project={project} isAdmin={isAdmin} onClose={() => setIsChanging(false)} onDone={(text) => { setIsChanging(false); setNotice(text); reload(); }} />}
      </>
    ),
  };
}
