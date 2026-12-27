import type { Metadata } from 'next';
import { StatusCard } from './status-card';

export const metadata: Metadata = { title: 'Estado del sistema · ContruControl', robots: { index: false } };

export default function StatusPage() {
  return (
    <main className="cc-page">
      <h1>Estado del sistema</h1>
      <StatusCard />
    </main>
  );
}
