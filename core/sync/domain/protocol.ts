/** What the phone and the server say to each other. Guide: docs/06-sincronizacion-offline.md. */
/** The version of what the phones send. The server also accepts the one before. */
export const schemaVersion = 1;
export const batchSize = 50;

export type Refusal = { code: string; message: string; fields?: Record<string, string> };
/** `is_seen`: the phone had seen the version that it changed, so it has everything of this one. Without it, somebody else may have changed something. */
export type SavedResult = { status: 'applied'; record: { id: string; version?: number; folio?: string; is_seen?: boolean } } | { status: 'rejected'; error: Refusal };
export type Result = { id: string } & (SavedResult | { status: 'conflict'; current?: object; message: string } | { status: 'blocked' } | { status: 'retry' });

export type RecordChange = { type: string; id: string; operation: 'upsert'; record: object } | { type: string; id: string; operation: 'delete' };
export type Download = { changes: RecordChange[]; next_cursor: string | null; has_more: boolean; project_ids: string[]; /** Part of a download from the start, which brings every project whole. */ is_first: boolean };
