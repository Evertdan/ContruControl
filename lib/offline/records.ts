import type { Download, RecordChange } from '@/core/sync/domain/protocol';
import { standInDay } from './keep.ts';
import { request, type LocalStore, type Stores } from './store.ts';

type Kept = { type: string; id: string; project: string; record: object };
/** A project, its budget and its people share the id. The rest say which project they belong to, if any. */
const projectOf = ({ type, id, record }: Extract<RecordChange, { operation: 'upsert' }>) => (type === 'project' || type === 'budget' || type === 'crew' ? id : ((record as { project_id?: string | null }).project_id ?? ''));

async function apply(stores: Stores, changes: RecordChange[]) {
  for (const change of changes) {
    // The day that this phone kept for itself leaves when the real one arrives.
    if (change.type === 'attendance' && change.operation === 'upsert') {
      const { project_id, work_date, employee_id } = change.record as { project_id: string; work_date: string; employee_id: string };
      await request(stores('records').delete(['attendance', standInDay(project_id, work_date, employee_id)]));
    }
    if (change.operation === 'delete') await request(stores('records').delete([change.type, change.id]));
    else await request(stores('records').put({ type: change.type, id: change.id, project: projectOf(change), record: change.record } satisfies Kept));
  }
}

export const readCursor = (store: LocalStore) => store.read(['meta'], (stores): Promise<string | undefined> => request(stores('meta').get('cursor')));
export const lastSync = (store: LocalStore) => store.read(['meta'], (stores): Promise<string | undefined> => request(stores('meta').get('synced_at')));

const savedProjects = async (stores: Stores) => (await request(stores('records').getAllKeys(IDBKeyRange.bound(['project', ''], ['project', '\uffff'])))).map((key) => (key as [string, string])[1]);
const readMissing = async (stores: Stores): Promise<string[]> => (await request(stores('meta').get('missing'))) ?? [];

/** Saves a page with its cursor, and forgets the projects that this person no longer has. After the last page, answers the ones that are missing. */
export async function saveDownload(store: LocalStore, cursor: string | undefined, { changes, next_cursor, has_more, project_ids, is_first }: Download): Promise<string[]> {
  return store.write(['records', 'meta'], async (stores) => {
    // It starts again: what this person could see before may not be theirs now.
    if (!cursor) {
      await request(stores('records').clear());
      await request(stores('meta').delete('dashboard'));
      await request(stores('meta').put(((await request(stores('meta').get('restarts'))) ?? 0) + 1, 'restarts'));
    }
    // A change of a project that is new here brings only a part of it: it is missing until it is downloaded whole.
    const before = await savedProjects(stores);
    const waiting = cursor ? await readMissing(stores) : [];
    const missing = is_first ? [] : project_ids.filter((id) => !before.includes(id) || waiting.includes(id));
    await request(stores('meta').put(missing, 'missing'));
    await apply(stores, changes);
    for (const gone of [...new Set([...before, ...(await savedProjects(stores))])].filter((id) => !project_ids.includes(id))) {
      for (const key of await request(stores('records').index('project').getAllKeys(gone))) await request(stores('records').delete(key));
    }
    await request(stores('meta').put(next_cursor, 'cursor'));
    if (has_more) return [];
    await request(stores('meta').put(new Date().toISOString(), 'synced_at'));
    return missing;
  });
}

/** A project that this person just got. It has no cursor of its own. */
export const saveProject = (store: LocalStore, id: string, { changes }: Download) =>
  store.write(['records', 'meta'], async (stores) => {
    await apply(stores, changes);
    await request(stores('meta').put((await readMissing(stores)).filter((one) => one !== id), 'missing'));
  });
export const forgetCursor = (store: LocalStore) => store.write(['meta'], (stores) => request(stores('meta').delete('cursor')));

export const listRecords = <T>(store: LocalStore, type: string) =>
  store.read(['records'], async (stores) => (await request(stores('records').getAll(IDBKeyRange.bound([type, ''], [type, '\uffff'])))).map(({ record }: Kept) => record as T));
