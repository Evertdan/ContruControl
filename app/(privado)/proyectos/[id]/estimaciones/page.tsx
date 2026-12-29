import type { Metadata } from 'next';
import { ProjectEstimates } from './project-estimates';

export const metadata: Metadata = { title: 'Estimaciones de la obra · ContruControl' };

export default async function ProjectEstimatesPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectEstimates id={(await params).id} />;
}
