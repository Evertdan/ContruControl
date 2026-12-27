import type { ReactNode } from 'react';
import { MemberProvider } from '@/components/navigation/member';
import { SyncProvider } from '@/components/offline/sync';
import { OpenOffline } from '@/components/open-offline';

export default function PrivateLayout({ children }: { children: ReactNode }) {
  return <><OpenOffline /><MemberProvider><SyncProvider>{children}</SyncProvider></MemberProvider></>;
}
