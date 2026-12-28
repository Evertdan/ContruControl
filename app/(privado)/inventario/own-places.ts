'use client';
import { useMember } from '@/components/navigation/member';
import { permissions, reaches } from '@/core/shared/permissions';
import { usePlaces } from './places';
import type { Place } from './stock';

/** The places where this person adjusts what there is. The same rule as the server: a warehouse is of everybody who has the permission. */
export function useOwnPlaces(): Place[] {
  const { userId, organization: { role, project_ids } } = useMember();
  return usePlaces().filter(({ project_id }) => (project_id ? reaches({ userId, role, projectIds: project_ids }, 'inventory.adjust', { projectId: project_id, createdBy: '' }) : Boolean(permissions['inventory.adjust'][role])));
}
