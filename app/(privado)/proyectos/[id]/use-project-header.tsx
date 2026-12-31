'use client';
import { useState, useSyncExternalStore } from 'react';
import { useMember } from '@/components/navigation/member';
import { useToday } from '@/components/navigation/today';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLoad } from '@/components/use-load';
import { daysBetween, formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import type { ProjectStatus } from '../project-status';
import { ChangeStatus, targetsOf } from './change-status';

type Project = { id: string; name: string; status: ProjectStatus; client_name?: string; location?: string; start_date?: string; execution_days?: number };

/** `día 23 de 90`. A project can take longer than planned. */
export function dayOf({ status, start_date, execution_days }: Project, today: string): string {
  if (status !== 'active' || !start_date) return '';
  const day = daysBetween(start_date, today) + 1;
  return day < 1 ? `empieza el ${formatDay(start_date)}` : `día ${day} de ${execution_days}`;
}

const wide = '(min-width: 1024px)';
const watch = (onChange: () => void, query = matchMedia(wide)) => (query.addEventListener('change', onChange), () => query.removeEventListener('change', onChange));
/** For what a desktop says or asks for in another way, and CSS cannot choose. */
export const useIsDesktop = () => useSyncExternalStore(watch, () => matchMedia(wide).matches, () => false);

/** What the tabs of a project share: whose it is and where, and how to change its status. */
export function useProjectHeader(id: string) {
  const { role } = useMember().organization;
  const { data: project, reload } = useLoad<Project>(`/api/projects/${id}`);
  const today = useToday();
  const isDesktop = useIsDesktop();
  const [isChanging, setIsChanging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const isAdmin = role === 'admin';
  const canChange = project && permissions['project.update'][role] && targetsOf(project.status, isAdmin).length > 0;
  const place = [project?.client_name, project?.location].filter(Boolean).join(' · ');
  return {
    name: project?.name,
    status: project?.status,
    place,
    /** A phone says which day it is; a desktop, where it is. */
    subtitle: isDesktop || !project ? place : [project.client_name, dayOf(project, today)].filter(Boolean).join(' · '),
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
