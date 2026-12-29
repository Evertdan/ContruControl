import type { Metadata } from 'next';
import { Estimates } from './estimates';

export const metadata: Metadata = { title: 'Estimaciones · ContruControl' };

export default function EstimatesPage() {
  return <Estimates />;
}
