import type { Metadata } from 'next';
import { ProjectReport } from './project-report';

export const metadata: Metadata = { title: 'Reporte de obra · ContruControl' };

export default async function ProjectReportPage({ searchParams }: { searchParams: Promise<{ obra?: string | string[] }> }) {
  const { obra } = await searchParams;
  return <ProjectReport asked={typeof obra === 'string' ? obra : ''} />;
}
