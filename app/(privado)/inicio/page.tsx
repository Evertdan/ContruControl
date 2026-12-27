import type { Metadata } from 'next';
import { Start } from './start';

export const metadata: Metadata = { title: 'Inicio · ContruControl' };

export default function StartPage() {
  return <Start />;
}
