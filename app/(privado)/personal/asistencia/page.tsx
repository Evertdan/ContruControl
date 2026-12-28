import type { Metadata } from 'next';
import { Week } from './week';

export const metadata: Metadata = { title: 'Asistencia · ContruControl' };

export default function WeekPage() {
  return <Week />;
}
