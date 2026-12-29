import type { Metadata } from 'next';
import { NewProject } from './new-project';

export const metadata: Metadata = { title: 'Nueva obra · ContruControl' };
type Query = Promise<Record<'cliente', string | string[] | undefined>>;

export default async function NewProjectPage({ searchParams }: { searchParams: Query }) {
  const { cliente } = await searchParams;
  return <NewProject clientId={typeof cliente === 'string' ? cliente : undefined} />;
}
