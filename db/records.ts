import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Action } from '@/core/shared/permissions';
import { recordChange } from './activity';
import type { Transaction } from './tenant';

type Values = Record<string, string | number | null>;
export type Saved<Fields> = Fields & { id: string; version: number; archived_at: string | null };
/** A table that people edit field by field: clients, concepts, suppliers... */
export type Kind<Fields extends Values> = {
  table: string;
  entityType: string;
  /** The permission to write; the caller already checked it. */
  action: Action;
  fields: (keyof Fields & string)[];
  /** What a query answers: the fields and the columns of `Saved`. */
  columns: SQL;
  messages: { missing: string; duplicate: string; changed: string };
};
type Author = { organizationId: string; userId: string };

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const pick = <Fields extends Values>({ fields }: Kind<Fields>, record: Fields): Values => Object.fromEntries(fields.map((name) => [name, record[name]!]));
const isSame = <Fields extends Values>({ fields }: Kind<Fields>, one: Fields, other: Fields) => fields.every((name) => one[name] === other[name]);
const changeOf = <Fields extends Values>({ action, entityType }: Kind<Fields>, { organizationId, userId }: Author, entityId: string) => ({ organizationId, userId, action, entityType, entityId });

/** With `lock`, nobody else can change it until the transaction ends. */
export async function findRecord<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, id: string, lock = false): Promise<Saved<Fields>> {
  const { rows } = uuid.test(id) ? await tx.execute(sql`select ${kind.columns} from ${sql.identifier(kind.table)} where id = ${id} ${lock ? sql`for update` : sql``}`) : { rows: [] };
  if (!rows[0]) throw new AppError('NOT_FOUND', kind.messages.missing);
  return rows[0] as Saved<Fields>;
}

/** Asking again with the same id and data answers the record already saved. */
export async function createRecord<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, author: Author, id: string, fields: Fields, summary: string) {
  const values = Object.entries({ id, organization_id: author.organizationId, created_by: author.userId, ...pick(kind, fields) });
  const { rowCount } = await tx.execute(sql`
    insert into ${sql.identifier(kind.table)} (${sql.join(values.map(([name]) => sql.identifier(name)), sql`, `)})
    values (${sql.join(values.map(([, value]) => sql`${value}`), sql`, `)}) on conflict (id) do nothing`);
  const created = rowCount === 1;
  // A record of another company is not visible: the id is taken all the same.
  const duplicate = () => new AppError('IDEMPOTENCY_CONFLICT', kind.messages.duplicate);
  const record = await findRecord(tx, kind, id).catch((error) => { throw error instanceof AppError ? duplicate() : error; });
  if (!isSame(kind, record, fields)) throw duplicate();
  if (created) await recordChange(tx, { ...changeOf(kind, author, id), summary, after: pick(kind, record) });
  return { record, created };
}

/** The version proves that the person saw the current data. The table's trigger counts it. */
export async function editRecord<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, author: Author, id: string, version: number, fields: Fields, summary: string) {
  const before = await findRecord(tx, kind, id, true);
  if (before.version !== version) throw new AppError('VERSION_CONFLICT', kind.messages.changed, undefined, before);
  if (isSame(kind, before, fields)) return before;
  const columns = sql.join(kind.fields.map((name) => sql`${sql.identifier(name)} = ${fields[name]}`), sql`, `);
  await tx.execute(sql`update ${sql.identifier(kind.table)} set ${columns} where id = ${id}`);
  await recordChange(tx, { ...changeOf(kind, author, before.id), summary, before: pick(kind, before), after: pick(kind, fields) });
  return findRecord(tx, kind, id);
}

/** Archiving or restoring twice changes nothing. `check` can refuse once the record is locked. */
export async function archiveRecord<Fields extends Values>(
  tx: Transaction, kind: Kind<Fields>, author: Author, id: string, archived: boolean, nameOf: (record: Fields) => string, check?: (record: Saved<Fields>) => Promise<void>,
) {
  const record = await findRecord(tx, kind, id, true);
  if ((record.archived_at !== null) === archived) return record;
  await check?.(record);
  await tx.execute(sql`update ${sql.identifier(kind.table)} set archived_at = ${archived ? sql`now()` : null} where id = ${id}`);
  await recordChange(tx, { ...changeOf(kind, author, record.id), summary: `${archived ? 'Archivó' : 'Restauró'} ${nameOf(record)}.`, before: { archived: !archived }, after: { archived } });
  return findRecord(tx, kind, id);
}
