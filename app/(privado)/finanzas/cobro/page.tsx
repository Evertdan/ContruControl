import type { Metadata } from 'next';
import { Accounts } from './accounts';

export const metadata: Metadata = { title: 'Por cobrar · ContruControl' };

/** A project opens it with its own accounts. */
export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ obra?: string | string[] }> }) {
  const { obra } = await searchParams;
  const project = typeof obra === 'string' ? obra : '';
  return <Accounts key={project} project={project} />;
}
