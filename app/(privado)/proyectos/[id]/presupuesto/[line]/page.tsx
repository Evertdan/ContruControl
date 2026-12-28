import type { Metadata } from 'next';
import { LineDetail } from './line-detail';

export const metadata: Metadata = { title: 'Partida · ContruControl' };

export default async function LinePage({ params }: { params: Promise<{ id: string; line: string }> }) {
  const { id, line } = await params;
  return <LineDetail id={id} line={line === 'sin-partida' ? 'none' : line} />;
}
