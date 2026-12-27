import { z } from 'zod';
import { AppError } from '@/core/shared/errors';

const cursors = z.tuple([z.string().refine((text) => !text.includes('\0')), z.uuid()]);
const invalid = () => new AppError('VALIDATION_FAILED', 'No pudimos leer esta lista. Vuelve a abrirla.');

/** Where a page of a list starts: after the last row of the one before, by its text and its id. */
export type Page = { limit: number; after?: [text: string, id: string] };

export function readPage(query: URLSearchParams): Page {
  // PostgreSQL cannot read this character, in the cursor or in any filter.
  if ([...query.values()].some((value) => value.includes('\0'))) throw invalid();
  const limit = z.coerce.number().int().min(1).max(100).safeParse(query.get('limit') ?? 50);
  if (!limit.success) throw invalid();
  const cursor = query.get('cursor');
  if (!cursor) return { limit: limit.data };
  try {
    return { limit: limit.data, after: cursors.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString())) };
  } catch {
    throw invalid();
  }
}

/** The answer of a list. `rows` has one more than the limit if there is another page. */
export function toPage<Row extends { id: string }>(rows: Row[], { limit }: Page, textOf: (row: Row) => string) {
  const data = rows.slice(0, limit);
  const last = rows.length > limit ? data.at(-1) : undefined;
  return { data, next_cursor: last ? Buffer.from(JSON.stringify([textOf(last), last.id])).toString('base64url') : null };
}
