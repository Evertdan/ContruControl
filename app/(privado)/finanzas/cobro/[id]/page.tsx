import type { Metadata } from 'next';
import { AccountDetail } from './account-detail';

export const metadata: Metadata = { title: 'Cuenta por cobrar · ContruControl' };

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  return <AccountDetail id={(await params).id} />;
}
