import type { ReactNode } from 'react';
import { MemberProvider } from '@/components/navigation/member';
import { OpenOffline } from '@/components/open-offline';

export default function PrivateLayout({ children }: { children: ReactNode }) {
  return <><OpenOffline /><MemberProvider>{children}</MemberProvider></>;
}
