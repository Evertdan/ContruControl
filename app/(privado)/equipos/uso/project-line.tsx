'use client';
import { useMember } from '@/components/navigation/member';
import { useRecords } from '@/components/offline/sync';
import { SelectField } from '@/components/ui/field';
import { permissions } from '@/core/shared/permissions';
import type { Machine } from '../capture';

type Props = { machine: Machine; projectId: string; lineId: string; error?: string | undefined; onChange: (projectId: string, lineId: string) => void };
/** Which project it worked for, and in which part of its budget. */
export function ProjectLine({ machine, projectId, lineId, error, onChange }: Props) {
  const { organization: { role } } = useMember();
  // Nobody would pay the hours of one that has a project.
  const isBound = machine.project_id !== null && !permissions['equipment.use_without_project'][role];
  const projects = useRecords<{ id: string; name: string; status: string }>('project') ?? [];
  const lines = useRecords<{ id: string; categories: { id: string; name: string }[] }>('budget')?.find(({ id }) => id === projectId)?.categories ?? [];
  return (
    <>
      <SelectField label="Obra" value={projectId} error={error} {...(isBound && { hint: 'Solo un Admin puede registrarlo sin obra.' })} onChange={(event) => onChange(event.target.value, '')}>
        {!isBound && <option value="">Sin obra</option>}
        {projects.filter(({ id, status }) => status === 'active' || id === projectId).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </SelectField>
      {lines.length > 0 && (
        <SelectField label="Partida (opcional)" value={lineId} onChange={(event) => onChange(projectId, event.target.value)}>
          <option value="">Sin partida</option>
          {lines.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
      )}
    </>
  );
}
