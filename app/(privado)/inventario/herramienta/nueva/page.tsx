import type { Metadata } from 'next';
import { NewTool } from './new-tool';

export const metadata: Metadata = { title: 'Agregar herramienta · ContruControl' };

export default function NewToolPage() {
  return <NewTool />;
}
