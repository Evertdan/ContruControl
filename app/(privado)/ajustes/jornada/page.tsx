import type { Metadata } from 'next';
import { WorkWeekSettings } from './work-week';

export const metadata: Metadata = { title: 'Jornada y descanso · ContruControl' };

export default function WorkWeekPage() {
  return <WorkWeekSettings />;
}
