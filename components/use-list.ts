'use client';
import { useEffect, useState } from 'react';
import { plain } from '@/core/shared/text';
import { useRecords } from './offline/sync';
import { useLoad } from './use-load';

type Page<Row, Totals, More = object> = { data: Row[]; next_cursor: string | null; totals: Totals } & More;

/** What is written, once the person stops for a moment: each letter does not ask again. */
export function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/** What this phone downloaded, for when there is no signal: its type, and the text where `q` is searched. */
type Offline<Row> = { type: string; text: (row: Row) => string };

/** A list of the API that arrives in pages. Another address, or reading again, starts from the first one. */
export function useList<Row, Totals = undefined, More = object>(path: string, query: Record<string, string>, offline?: Offline<Row>) {
  const asked = new URLSearchParams(Object.entries(query).filter(([, value]) => value)).toString();
  const { status, data: first, reload } = useLoad<Page<Row, Totals, More>>(`${path}?${asked}`);
  const kept = useRecords<Row & { name: string; archived_at?: string | null }>(status === 0 ? offline?.type : undefined);
  const [rest, setRest] = useState<{ of: object; pages: Page<Row, Totals>[] }>();
  // Like the pages, both belong to one list: another search does not wait for them nor shows their failure.
  const [asking, setAsking] = useState<{ of: object; hasFailed: boolean }>();
  const isBusy = Boolean(first && asking?.of === first && !asking.hasFailed);
  const hasFailed = Boolean(first && asking?.of === first && asking.hasFailed);
  const pages = first ? [first, ...(rest?.of === first ? rest.pages : [])] : [];
  const cursor = pages.at(-1)?.next_cursor;
  async function more() {
    if (!first || !cursor || isBusy) return;
    setAsking({ of: first, hasFailed: false });
    try {
      const answer = await fetch(`${path}?${asked}&cursor=${encodeURIComponent(cursor)}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!answer.ok) throw new Error(`The list answered ${answer.status}`);
      setRest({ of: first, pages: [...pages.slice(1), await answer.json()] });
      setAsking((one) => (one?.of === first ? undefined : one));
    } catch {
      setAsking((one) => (one?.of === first ? { of: first, hasFailed: true } : one));
    }
  }
  if (status === 0 && offline && kept) {
    const found = kept.filter((row) => !row.archived_at && plain(offline.text(row)).includes(plain(query.q ?? ''))).sort((a, b) => a.name.localeCompare(b.name, 'es-MX'));
    return { status, rows: found as Row[], first: undefined, totals: undefined, reload, next: { isLeft: false, isBusy: false, hasFailed: false, more } };
  }
  return { status, rows: first && pages.flatMap(({ data }) => data), first, totals: first?.totals, reload, next: { isLeft: Boolean(cursor), isBusy, hasFailed, more } };
}
