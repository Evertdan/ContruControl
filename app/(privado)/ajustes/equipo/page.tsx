import type { Metadata } from 'next';
import { Team } from './team';

export const metadata: Metadata = { title: 'Equipo y permisos · ContruControl' };

export default function TeamPage() {
  return <Team />;
}
