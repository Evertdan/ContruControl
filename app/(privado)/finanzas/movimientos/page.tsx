import type { Metadata } from 'next';
import { noFilter } from './empty-filter';
import { Movements } from './movements';

export const metadata: Metadata = { title: 'Movimientos · ContruControl' };

/** Another screen can open it already filtered. */
export default async function MovementsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const initial = Object.fromEntries(Object.entries(await searchParams).filter(([name, value]) => name in noFilter && typeof value === 'string'));
  return <Movements key={JSON.stringify(initial)} initial={initial} />;
}
