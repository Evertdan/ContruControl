'use client';
import { useRecords } from '@/components/offline/sync';
import { SelectField } from '@/components/ui/field';

type Props = { projectId: string; lineId: string; error?: string | undefined; onChange: (projectId: string, lineId: string) => void };
/** Which project it worked for, and in which part of its budget. */
export function ProjectLine({ projectId, lineId, error, onChange }: Props) {
  const projects = useRecords<{ id: string; name: string; status: string }>('project') ?? [];
  const lines = useRecords<{ id: string; categories: { id: string; name: string }[] }>('budget')?.find(({ id }) => id === projectId)?.categories ?? [];
  return (
    <>
      <SelectField label="Obra" value={projectId} error={error} onChange={(event) => onChange(event.target.value, '')}>
        <option value="">Sin obra</option>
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
