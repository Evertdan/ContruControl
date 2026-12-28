import type { Metadata } from 'next';
import { Tools } from './tools';

export const metadata: Metadata = { title: 'Herramienta · ContruControl' };

export default function ToolsPage() {
  return <Tools />;
}
