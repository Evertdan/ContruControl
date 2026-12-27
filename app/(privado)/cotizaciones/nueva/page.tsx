import type { Metadata } from 'next';
import { Quoter } from './quoter';

export const metadata: Metadata = { title: 'Nueva cotización · ContruControl' };

type Query = Promise<Record<'cliente' | 'plantilla', string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined);

export default async function NewQuotePage({ searchParams }: { searchParams: Query }) {
  const { cliente, plantilla } = await searchParams;
  return <Quoter clientId={one(cliente)} templateId={one(plantilla)} />;
}
