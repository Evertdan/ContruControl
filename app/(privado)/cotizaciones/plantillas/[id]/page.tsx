import type { Metadata } from 'next';
import { TemplateDetail } from './template-detail';

export const metadata: Metadata = { title: 'Plantilla · ContruControl' };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  return <TemplateDetail id={(await params).id} />;
}
