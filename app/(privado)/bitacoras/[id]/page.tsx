import type { Metadata } from 'next';
import { LogDetail } from './log-detail';

export const metadata: Metadata = { title: 'Bitácora · ContruControl' };

export default async function LogDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <LogDetail id={(await params).id} />;
}
