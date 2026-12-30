import type { Metadata } from 'next';
import { NewMaterial } from './new-material';

export const metadata: Metadata = { title: 'Agregar material · ContruControl' };

export default function NewMaterialPage() {
  return <NewMaterial />;
}
