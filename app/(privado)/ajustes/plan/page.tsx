import type { Metadata } from 'next';
import { Plan } from './plan';

export const metadata: Metadata = { title: 'Plan y pago · ContruControl' };

export default function PlanPage() {
  return <Plan />;
}
