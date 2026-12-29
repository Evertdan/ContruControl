import { LocalStore, request, type Account } from './store.ts';

export type Kept<Content> = { id: string; content: Content };
/** One after the other, so what was written last is what stays. */
let last: Promise<unknown> = Promise.resolve();

function withStore<T>(account: Account, work: (store: LocalStore) => Promise<T>): Promise<T> {
  const now = last.then(async () => {
    const store = await LocalStore.open(account);
    try { return await work(store); } finally { store.close(); }
  });
  last = now.catch(() => {});
  return now;
}

/** A form that is not in the server yet. Another person or company on the same phone does not see it. */
export const keepDraft = <Content>(account: Account, id: string, content: Content) => withStore(account, (store) => store.write(['drafts'], (stores) => request(stores('drafts').put({ id, content } satisfies Kept<Content>))));
export const readDraft = <Content>(account: Account, id: string): Promise<Content | null> => withStore(account, (store) => store.read(['drafts'], async (stores) => ((await request(stores('drafts').get(id))) as Kept<Content> | undefined)?.content ?? null));
export const dropDraft = (account: Account, id: string) => withStore(account, (store) => store.write(['drafts'], (stores) => request(stores('drafts').delete(id))));
/** Every form that was left without saving. */
export const listDrafts = <Content>(account: Account) => withStore(account, (store) => store.read(['drafts'], (stores) => request(stores('drafts').getAll()) as Promise<Kept<Content>[]>));
