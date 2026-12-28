import type { Metadata } from 'next';
import { CorrectRefused } from './correct-refused';

export const metadata: Metadata = { title: 'Corregir gasto · ContruControl' };

export default function CorrectRefusedPage() {
  return <CorrectRefused />;
}
