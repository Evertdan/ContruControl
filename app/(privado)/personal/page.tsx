import type { Metadata } from 'next';
import { Workers } from './workers';

export const metadata: Metadata = { title: 'Personal · ContruControl' };

export default function WorkersPage() {
  return <Workers />;
}
