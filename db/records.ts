import { sql, type SQL } from 'drizzle-orm';
import { AppError } from '@/core/shared/errors';
import type { Action, EntityType } from '@/core/shared/permissions';
import { recordChange } from './activity';
import type { Transaction } from './tenant';

type Values = Record<string, string | number | boolean | null | string[]>;
export type Saved<Fields> = Fields & { id: string; version: number; archived_at: string | null };
/** A table that people edit field by field: clients, concepts, suppliers... */
export type Kind<Fields extends Values> = {
  table: string;
  entityType: EntityType;
  /** The permission to write; the caller already checked it. */
  action: Action;
  fields: (keyof Fields & string)[];
  /** What a query answers: the fields and the columns of `Saved`. */
  columns: SQL;
  messages: { missing: string; duplicate: string; changed: string };
};
/** The lines of a record, such as the concepts of a template: they are saved with it and share its version. */
export type Lines = {
  /** The new lines, as a text that is equal only when they are. */
  value: string;
  /** The saved lines, in the same format. */
  read: () => Promise<string>;
  /** The record as people see it, with its lines, for whoever arrives late. */
  attach: (record: { id: string }) => Promise<object>;
  /** Replaces the saved lines. */
  save: () => Promise<void>;
};
/** With `projectId`, the change is part of the activity of that project. */
type Author = { organizationId: string; userId: string; projectId?: string };

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const pick = <Fields extends Values>({ fields }: Kind<Fields>, record: Fields): Values => Object.fromEntries(fields.map((name) => [name, record[name]!]));
const isSame = <Fields extends Values>({ fields }: Kind<Fields>, one: Fields, other: Fields) => fields.every((name) => JSON.stringify(one[name]) === JSON.stringify(other[name]));
/** A list is one value and not one for each of its texts. */
const param = (value: Values[string]) => (Array.isArray(value) ? sql`${sql.param(value)}` : sql`${value}`);
const changeOf = <Fields extends Values>({ action, entityType }: Kind<Fields>, { organizationId, userId, projectId }: Author, entityId: string) => ({ organizationId, userId, projectId, action, entityType, entityId });

/** With `lock`, nobody else can change it until the transaction ends. What only refers to it is still saved: otherwise, two that take a project and a machine in another order wait for each other. */
export async function findRecord<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, id: string, lock = false): Promise<Saved<Fields>> {
  const { rows } = uuid.test(id) ? await tx.execute(sql`select ${kind.columns} from ${sql.identifier(kind.table)} where id = ${id} ${lock ? sql`for no key update` : sql``}`) : { rows: [] };
  if (!rows[0]) throw new AppError('NOT_FOUND', kind.messages.missing);
  return rows[0] as Saved<Fields>;
}

/** The ones that exist, in any order. */
export async function findRecords<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, ids: string[]): Promise<Saved<Fields>[]> {
  if (ids.length === 0) return [];
  const { rows } = await tx.execute(sql`select ${kind.columns} from ${sql.identifier(kind.table)} where id = any(${sql.param(ids)}::uuid[])`);
  return rows as Saved<Fields>[];
}

/** Asking again with the same id and data answers the record already saved. */
export async function createRecord<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, author: Author, id: string, fields: Fields, summary: string, lines?: Lines) {
  const values = Object.entries({ id, organization_id: author.organizationId, created_by: author.userId, ...pick(kind, fields) });
  const { rowCount } = await tx.execute(sql`
    insert into ${sql.identifier(kind.table)} (${sql.join(values.map(([name]) => sql.identifier(name)), sql`, `)})
    values (${sql.join(values.map(([, value]) => param(value!)), sql`, `)}) on conflict (id) do nothing`);
  const created = rowCount === 1;
  // A record of another company is not visible: the id is taken all the same.
  const duplicate = () => new AppError('IDEMPOTENCY_CONFLICT', kind.messages.duplicate);
  const record = await findRecord(tx, kind, id).catch((error) => { throw error instanceof AppError ? duplicate() : error; });
  if (!isSame(kind, record, fields) || (!created && lines && (await lines.read()) !== lines.value)) throw duplicate();
  if (created) {
    await lines?.save();
    await recordChange(tx, { ...changeOf(kind, author, id), summary, after: { ...pick(kind, record), lines: lines?.value } });
  }
  return { record, created };
}

/** The version proves that the person saw the current data. The table's trigger counts it. */
export async function editRecord<Fields extends Values>(tx: Transaction, kind: Kind<Fields>, author: Author, id: string, version: number, fields: Fields, summary: string, lines?: Lines) {
  const before = await findRecord(tx, kind, id, true);
  const saved = await lines?.read();
  // Before the version: what is asked again because its answer was lost is already here, and nobody changed it.
  if (isSame(kind, before, fields) && saved === lines?.value) return before;
  if (before.version !== version) throw new AppError('VERSION_CONFLICT', kind.messages.changed, undefined, lines ? await lines.attach(before) : before);
  const columns = sql.join(kind.fields.map((name) => sql`${sql.identifier(name)} = ${param(fields[name]!)}`), sql`, `);
  await tx.execute(sql`update ${sql.identifier(kind.table)} set ${columns} where id = ${id}`);
  if (saved !== lines?.value) await lines?.save();
  await recordChange(tx, { ...changeOf(kind, author, before.id), summary, before: { ...pick(kind, before), lines: saved }, after: { ...pick(kind, fields), lines: lines?.value } });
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
