import { roles, type Role } from './permissions.ts';

/** Which roles the server can tell about each type of notice. Its test compares this with what the server does. */
export const noticeAudience: Record<'receivables' | 'approvals' | 'projects' | 'stock' | 'attendance' | 'equipment', readonly Role[]> = {
  receivables: ['admin', 'accountant'],
  approvals: roles,
  projects: ['admin', 'manager'],
  stock: ['manager', 'resident'],
  attendance: ['admin', 'manager', 'resident'],
  equipment: ['admin', 'manager'],
};
