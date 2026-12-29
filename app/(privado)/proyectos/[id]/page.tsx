import type { Metadata } from 'next';
import { ProjectDetail } from './project-detail';

export const metadata: Metadata = { title: 'Obra · ContruControl' };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectDetail id={(await params).id} />;
}
