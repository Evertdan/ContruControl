import type { Metadata } from 'next';
import { NewClient } from './new-client';

export const metadata: Metadata = { title: 'Nuevo cliente · ContruControl' };

export default function NewClientPage() {
  return <NewClient />;
}
