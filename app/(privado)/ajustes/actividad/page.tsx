import type { Metadata } from 'next';
import { Activity } from './activity';

export const metadata: Metadata = { title: 'Actividad · ContruControl' };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ persona?: string | string[] }> }) {
  const { persona } = await searchParams;
  return <Activity who={typeof persona === 'string' ? persona : ''} />;
}
