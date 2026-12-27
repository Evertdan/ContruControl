import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { authorizeProject } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { listLogs, type ListedLog } from '@/db/daily-log-list';
import { findLog } from '@/db/daily-logs';
import { readPage, toPage } from '@/lib/server/page';
import { findProject } from '@/db/projects';
import { withOrganization } from '@/db/tenant';
import { companyDays } from '@/db/transactions';
import { readFields } from '@/lib/server/fields';
import { logTypes, type LogType } from '../domain/daily-log';

const day = z.iso.date('Revisa las fechas.').refine((one) => one >= '2000-01-01', 'Revisa las fechas.').optional();
const filters = z.object({ project_id: z.uuid('Elige una obra.').toLowerCase(), from: day, to: day, type: z.enum(Object.keys(logTypes) as [LogType]).optional() });

/** The logs of a project between two dates. `is_today_missing` tells an active project that nobody has started the one of today. */
export async function getLogs(person: AuthContext, query: URLSearchParams, db: Database = database()): Promise<{ data: ListedLog[]; next_cursor: string | null; is_today_missing: boolean }> {
  const page = readPage(query);
  const asked = readFields(filters, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  authorizeProject(person, 'daily_log.read', asked.project_id);
  return withOrganization(db, person.organizationId, async (tx) => {
    const { status } = await findProject(tx, asked.project_id);
    const { today } = await companyDays(tx, person.organizationId, null);
    const isMissing = status === 'active' && !(await findLog(tx, { projectId: asked.project_id, date: today }));
    return { ...toPage(await listLogs(tx, page, asked), page, ({ log_date }) => log_date), is_today_missing: isMissing };
  });
}
