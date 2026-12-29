import type { Metadata } from 'next';
import { SignEstimate } from './sign-estimate';

export const metadata: Metadata = { title: 'Firmar estimación · ContruControl' };

export default async function SignEstimatePage({ params }: { params: Promise<{ id: string }> }) {
  return <SignEstimate id={(await params).id} />;
}
