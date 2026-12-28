import type { ReactNode } from 'react';
import { MemberProvider } from '@/components/navigation/member';

export default function PrivateLayout({ children }: { children: ReactNode }) {
  return <MemberProvider>{children}</MemberProvider>;
}
