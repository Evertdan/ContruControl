import type { Metadata } from 'next';
import { Flow } from './flow';

export const metadata: Metadata = { title: 'Flujo del periodo · ContruControl' };

export default function FlowPage() {
  return <Flow />;
}
