import type { Metadata } from 'next';
import { NewEstimate } from '../estimate-form';

export const metadata: Metadata = { title: 'Nueva estimación · ContruControl' };

export default function NewEstimatePage() {
  return <NewEstimate />;
}
