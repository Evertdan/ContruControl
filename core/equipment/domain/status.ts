export type Status = 'active' | 'failure' | 'maintenance' | 'inactive' | 'in_transit';

/** From each state, the ones that follow, as in docs/08-estados-y-flujos.md. */
const next: Record<Status, readonly Status[]> = {
  active: ['failure', 'maintenance', 'inactive', 'in_transit'],
  failure: ['maintenance', 'active'],
  maintenance: ['active', 'inactive'],
  inactive: ['active', 'in_transit'],
  in_transit: ['active', 'inactive'],
};
export const canPass = (from: Status, to: Status): boolean => next[from].includes(to);

export const statusNames: Record<Status, string> = { active: 'activo', failure: 'con falla', maintenance: 'en mantenimiento', inactive: 'inactivo', in_transit: 'en tránsito' };
