import { describe, expect, it } from 'vitest';
import { watchedBy } from '@/core/dashboard/application/watched';
import { noticeOf } from '@/core/notifications/application/notice';
import type { Attention } from '@/db/dashboard';
import { noticeTypes } from '@/db/notifications';
import { noticeAudience } from './notice-audience.ts';
import { permissions, roles, type Role } from './permissions.ts';

/** What the server creates for a role: by watching the data, and after what somebody captured is decided. */
function sentTo(role: Role): Set<string> {
  const { organizationId: _, userId: __, isAdmin: ___, ...watched } = watchedBy({ role, userId: 'u', organizationId: 'o', projectIds: [] });
  const types = Object.entries(watched).flatMap(([kind, reach]) => {
    const matter = { kind: kind as Attention['kind'], severity: 'warning' as const, id: 'x', project_id: null, project_name: null, title: 't', amount_cents: 0, date: '2026-01-01' };
    return (reach && noticeOf(matter, '2026-01-01')?.type) || [];
  });
  // Whoever captured an expense, an order or a quote is told its answer.
  const hasAnswers = (['expense.create', 'order.create', 'quote.create'] as const).some((action) => permissions[action][role]);
  return new Set<string>([...types, ...(hasAnswers ? ['approvals'] : [])]);
}

describe('who receives each type of notice', () => {
  it('lists every type of the server', () => expect(Object.keys(noticeAudience).sort()).toEqual([...noticeTypes].sort()));
  it.each(roles)('offers a %s exactly what the server sends', (role) => {
    expect(noticeTypes.filter((type) => noticeAudience[type].includes(role))).toEqual(noticeTypes.filter((type) => sentTo(role).has(type)));
  });
});
