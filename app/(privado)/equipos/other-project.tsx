'use client';
import { useState } from 'react';
import type { useSend } from '@/components/use-send';
import { ProjectField } from './equipment-form';

/** Another project for a cost that the server refused because its own one is stopped. Only then it is asked. */
export function useOtherProject({ problem, forget }: Pick<ReturnType<typeof useSend>, 'problem' | 'forget'>, hasCost: boolean) {
  const [isStopped, setIsStopped] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  const isRefused = problem?.code === 'INVALID_TRANSITION' && Boolean(problem.fields.project_id);
  if (isRefused && !isStopped) setIsStopped(true);
  const isNeeded = isStopped && hasCost;
  return {
    isNeeded,
    said: isNeeded ? { project_id: projectId } : {},
    /** Whether it can be sent. If it is not chosen yet, it says so. */
    check() {
      setIsMissing(isNeeded && !projectId);
      return !isNeeded || projectId !== '';
    },
    /** On another day, its own project may still take the cost. */
    startAgain() { forget(); setIsStopped(false); },
    field: isNeeded && (
      <ProjectField
        label="Cargar el costo a otra obra" empty="Elige una obra" hint="El equipo sigue asignado donde está." value={projectId} error={isMissing ? 'Elige otra obra.' : isRefused ? undefined : problem?.fields.project_id}
        onChange={(event) => { setProjectId(event.target.value); setIsMissing(false); }}
      />
    ),
  };
}
