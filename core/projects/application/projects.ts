import type { AuthContext } from '@/core/access/application/get-auth-context';
import { stayWithinPlan } from '@/core/billing/application/subscription';
import { profitsOf } from '@/core/finance/application/project-summary';
import { AppError } from '@/core/shared/errors';
import { authorize, authorizeProject, permissions } from '@/core/shared/permissions';
import { database, type Database } from '@/db/client';
import { clients } from '@/db/clients';
import { findOrganization } from '@/db/organizations';
import { progressOf } from '@/db/progress';
import { addMembers, areInProject, countProjects, findProject, knownMembers, listProjects, projectDetails, projects, type SavedProject } from '@/db/projects';
import { createRecord, editRecord, findRecord } from '@/db/records';
import { withOrganization } from '@/db/tenant';
import { readFields } from '@/lib/server/fields';
import { readPage, toPage } from '@/lib/server/page';
import { openAdvance } from './open-advance.ts';
import { newProject, projectChanges, projectQuery } from './project-input.ts';

const invalid = 'Revisa los datos de la obra.';
const money = ['contract_cents', 'rounding_cents', 'tax_kind', 'tax_rate', 'advance_rate', 'payment_terms'] as const;
type ShownProject = Omit<SavedProject, (typeof money)[number]> & Partial<SavedProject>;

/** A resident sees the work, not what it is worth. */
export function shownProject({ role }: AuthContext, project: SavedProject): ShownProject {
  if (permissions['project.read_costs'][role]) return project;
  return Object.fromEntries(Object.entries(project).filter(([name]) => !money.some((hidden) => hidden === name))) as ShownProject;
}

/** Creates the project, its people and its advance. Asking again with the same id answers the one saved. */
export async function createNewProject(person: AuthContext, input: unknown, db: Database = database()) {
  authorize(person, 'project.create');
  const { id, members: asked, ...fields } = readFields(newProject, input, invalid);
  const { organizationId, userId, memberId } = person;
  return withOrganization(db, organizationId, async (tx) => {
    const client = await findRecord(tx, clients, fields.client_id, true).catch((error) => {
      throw error instanceof AppError ? new AppError('VALIDATION_FAILED', invalid, { client_id: 'Elige un cliente.' }) : error;
    });
    // A repeated request keeps the tax rate that the project already has.
    const saved = await findRecord(tx, projects, id).catch((error) => { if (!(error instanceof AppError)) throw error; });
    const { tax_rate } = fields.tax_kind === 'exempt' ? { tax_rate: '0' } : saved ?? (await findOrganization(tx, organizationId));
    const owner = { organizationId, userId, projectId: id };
    const { record, created } = await createRecord(tx, projects, owner, id, { ...fields, tax_rate }, `Creó la obra ${fields.name}.`);
    if (created) {
      if (client.archived_at) throw new AppError('VALIDATION_FAILED', invalid, { client_id: 'Este cliente está archivado. Restáuralo o elige otro.' });
      const members = [...new Set([...asked, memberId])];
      if ((await knownMembers(tx, members)) !== members.length) throw new AppError('VALIDATION_FAILED', invalid, { members: 'Una de las personas ya no está en tu equipo.' });
      // After the people, as a quote does: in another order, two requests could wait for each other.
      await stayWithinPlan(tx, organizationId, 'projects');
      await addMembers(tx, owner, members);
      await openAdvance(tx, owner, client, record);
    } else if (!(await areInProject(tx, id, [...new Set(authorize(person, 'project.read') === 'organization' ? asked : [...asked, memberId])]))) {
      // Nor can it show the project to a manager who is not in it.
      // Answering that all went well would leave somebody out without anybody knowing.
      throw new AppError('IDEMPOTENCY_CONFLICT', projects.messages.duplicate);
    }
    return { record: record as unknown as SavedProject, created };
  });
}

export async function getProject(person: AuthContext, id: string, db: Database = database()): Promise<ShownProject> {
  authorizeProject(person, 'project.read', id.toLowerCase());
  return withOrganization(db, person.organizationId, async (tx) => shownProject(person, await findProject(tx, id)));
}

export async function getProjects(person: AuthContext, query: URLSearchParams, db: Database = database()) {
  const projectIds = authorize(person, 'project.read') === 'organization' ? undefined : person.projectIds;
  const page = readPage(query);
  const { q: search, ...filter } = readFields(projectQuery, Object.fromEntries(query), 'No pudimos leer esta lista. Vuelve a abrirla.');
  if (filter.order !== 'recent') authorize(person, 'project.read_costs'); // the order would tell which one is worth or advanced more
  return withOrganization(db, person.organizationId, async (tx) => {
    const { data, next_cursor } = toPage(await listProjects(tx, page, { ...filter, search, projectIds }), page, ({ place }) => place);
    const ids = data.map(({ id }) => id);
    const seen = permissions['project.read_costs'][person.role] ? { progress: await progressOf(tx, ids), profits: await profitsOf(tx, ids) } : undefined;
    return { data: data.map(({ place: _, ...project }) => ({ ...shownProject(person, project), ...seen?.progress.get(project.id), ...(seen && { estimated_profit_cents: project.status === 'cancelled' ? null : seen.profits.get(project.id)! }) })), next_cursor, counts: await countProjects(tx, projectIds) };
  });
}

export async function editProject(person: AuthContext, id: string, input: unknown, db: Database = database()): Promise<ShownProject> {
  const projectId = id.toLowerCase();
  authorizeProject(person, 'project.update', projectId);
  const { version, ...fields } = readFields(projectChanges, input, invalid);
  const { organizationId, userId } = person;
  return withOrganization(db, organizationId, async (tx) =>
    shownProject(person, (await editRecord(tx, projectDetails, { organizationId, userId, projectId }, projectId, version, fields, `Editó la obra ${fields.name}.`)) as unknown as SavedProject));
}
