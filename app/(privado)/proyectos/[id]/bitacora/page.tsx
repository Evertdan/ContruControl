import type { Metadata } from 'next';
import { ProjectLogs } from './project-logs';

export const metadata: Metadata = { title: 'Bitácora de la obra · ContruControl' };

export default async function ProjectLogsPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectLogs id={(await params).id} />;
}
