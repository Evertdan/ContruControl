import type { Metadata } from 'next';
import { NewAccount } from './new-account';

export const metadata: Metadata = { title: 'Nueva cuenta por cobrar · ContruControl' };

export default function NewAccountPage() {
  return <NewAccount />;
}
