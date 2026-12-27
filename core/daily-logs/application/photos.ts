import { z } from 'zod';
import type { AuthContext } from '@/core/access/application/get-auth-context';
import { AppError } from '@/core/shared/errors';
import { authorizeProject } from '@/core/shared/permissions';
import { recordChange } from '@/db/activity';
import { database, type Database } from '@/db/client';
import { linkPhoto, type PhotoDetails } from '@/db/files';
import { categoryNames, isCategoryOf, listPhotos, type ProjectPhoto } from '@/db/photos';
import { findProject } from '@/db/projects';
import { withOrganization, type Transaction } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';

const day = z.iso.date('Revisa las fechas.').refine((one) => one >= '2000-01-01', 'Revisa las fechas.').optional();
const filters = z.object({ project_id: z.uuid('Elige una obra.').toLowerCase(), from: day, to: day, budget_category_id: z.uuid('Elige una partida.').optional() });

export async function checkCategory(tx: Transaction, projectId: string, details: PhotoDetails): Promise<void> {
  if (!(await isCategoryOf(tx, projectId, details))) throw new AppError('VALIDATION_FAILED', 'Elige una partida de esta obra.', { budget_category_id: 'Elige una partida de esta obra.' });
}

/** Adds a photo straight to the gallery. A finished project also takes them: they show how it was delivered. */
export async function addProjectPhoto(tx: Transaction, person: AuthContext, fileId: string, projectId: string, details: PhotoDetails): Promise<void> {
  authorizeProject(person, 'daily_log.create', projectId);
  const { name } = await findProject(tx, projectId);
  await checkCategory(tx, projectId, details);
  const { organizationId, userId } = person;
  // It arrived before, and only the answer was lost.
  if (!(await linkPhoto(tx, { id: fileId, organizationId, createdBy: userId }, { type: 'project', id: projectId }, details))) return;
  await recordChange(tx, { organizationId, userId, projectId, action: 'daily_log.create', entityType: 'project', entityId: projectId, summary: `Agregó una foto a la obra ${name}.` });
}

/** The gallery of a project, with the names of its budget lines to filter it. */
export async function getPhotos(person: AuthContext, projectId: string, query: URLSearchParams, db: Database = database()): Promise<{ data: ProjectPhoto[]; next_cursor: string | null; categories: { id: string; name: string }[] }> {
  const page = readPage(query);
  const asked = readFields(filters, { ...Object.fromEntries(query), project_id: projectId }, 'No pudimos leer esta lista. Vuelve a abrirla.');
  authorizeProject(person, 'daily_log.read', asked.project_id);
  return withOrganization(db, person.organizationId, async (tx) => {
    await findProject(tx, asked.project_id);
    const { data, next_cursor } = toPage(await listPhotos(tx, page, asked), page, ({ place_in_list }) => place_in_list);
    return { data: data.map(({ place_in_list: _, ...photo }) => photo), next_cursor, categories: await categoryNames(tx, asked.project_id) };
  });
}
