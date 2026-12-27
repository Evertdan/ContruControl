import type { Metadata } from 'next';
import { NewTemplate } from '../template-form';

export const metadata: Metadata = { title: 'Nueva plantilla · ContruControl' };

export default function NewTemplatePage() {
  return <NewTemplate />;
}
