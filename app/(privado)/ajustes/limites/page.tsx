import type { Metadata } from 'next';
import { ApprovalLimits } from './approval-limits';

export const metadata: Metadata = { title: 'Límites de autorización · ContruControl' };

export default function LimitsPage() {
  return <ApprovalLimits />;
}
