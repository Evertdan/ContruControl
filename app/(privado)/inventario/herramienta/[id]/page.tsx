import type { Metadata } from 'next';
import { ToolDetail } from './tool-detail';

export const metadata: Metadata = { title: 'Herramienta · ContruControl' };

export default async function ToolPage({ params }: { params: Promise<{ id: string }> }) {
  return <ToolDetail id={(await params).id} />;
}
