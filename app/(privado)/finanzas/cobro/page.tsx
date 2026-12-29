import type { Metadata } from 'next';
import { Accounts } from './accounts';

export const metadata: Metadata = { title: 'Por cobrar · ContruControl' };

export default function AccountsPage() {
  return <Accounts />;
}
