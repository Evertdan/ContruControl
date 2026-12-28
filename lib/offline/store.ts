/** The local base of one person in one company. Another person on the same phone opens a different one. */
export type Account = { userId: string; organizationId: string };
const baseOf = ({ userId, organizationId }: Account) => `cc_${userId}_${organizationId}`;

const request = <T>(asked: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  asked.onsuccess = () => resolve(asked.result);
  asked.onerror = () => reject(asked.error);
});

/** Each version adds what it needs. None may delete or change the queue: it has work that exists nowhere else. */
const upgrades: ((base: IDBDatabase) => void)[] = [
  (base) => {
    base.createObjectStore('records', { keyPath: ['type', 'id'] }).createIndex('project', 'project');
    base.createObjectStore('outbox', { keyPath: 'place', autoIncrement: true }).createIndex('id', 'id', { unique: true });
    base.createObjectStore('blobs', { keyPath: 'id' });
    base.createObjectStore('drafts', { keyPath: 'id' });
    base.createObjectStore('meta');
  },
];
export type StoreName = 'records' | 'outbox' | 'blobs' | 'drafts' | 'meta';
export type Stores = (name: StoreName) => IDBObjectStore;

export class LocalStore {
  readonly account: Account;
  readonly name: string;
  private readonly base: IDBDatabase;
  /** Another tab erased the data, because the access ended. */
  erased = false;
  private constructor(account: Account, base: IDBDatabase) {
    this.account = account;
    this.name = base.name;
    this.base = base;
    // Another tab updates the app or erases the data: this one must not hold it back.
    base.onversionchange = ({ newVersion }) => {
      this.erased = newVersion === null;
      base.close();
    };
  }

  static async open(account: Account): Promise<LocalStore> {
    const opening = indexedDB.open(baseOf(account), upgrades.length);
    opening.onupgradeneeded = ({ oldVersion }) => { for (const upgrade of upgrades.slice(oldVersion)) upgrade(opening.result); };
    return new LocalStore(account, await request(opening));
  }

  read = <T>(names: StoreName[], work: (stores: Stores) => Promise<T>) => this.run(names, 'readonly', work);
  /** Everything is saved or nothing is. It ends when the phone wrote it, so closing the app loses nothing. */
  write = <T>(names: StoreName[], work: (stores: Stores) => Promise<T>) => this.run(names, 'readwrite', work);

  private async run<T>(names: StoreName[], mode: IDBTransactionMode, work: (stores: Stores) => Promise<T>): Promise<T> {
    const transaction = this.base.transaction(names, mode, { durability: 'strict' });
    const ended = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    try {
      const result = await work((name) => transaction.objectStore(name));
      await ended;
      return result;
    } catch (error) {
      ended.catch(() => {}); // the first error is the one to tell
      try { transaction.abort(); } catch { /* it had already ended */ }
      throw error;
    }
  }

  close() { this.base.close(); }
}

/** Erases everything that this person had in the phone, the queue included. */
export async function eraseAccount(account: Account): Promise<void> {
  await request(indexedDB.deleteDatabase(baseOf(account)));
}

/** Erases what this person had of the companies where they no longer work, also if the app was closed when the access ended. */
export async function eraseEnded(userId: string, organizationIds: string[]): Promise<void> {
  const [mine, current] = [`cc_${userId}_`, organizationIds.map((organizationId) => baseOf({ userId, organizationId }))];
  const ended = (await indexedDB.databases()).flatMap(({ name }) => (name?.startsWith(mine) && !current.includes(name) ? [name] : []));
  await Promise.all(ended.map((name) => request(indexedDB.deleteDatabase(name))));
}

export { request };
