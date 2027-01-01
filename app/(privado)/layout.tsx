import type { ReactNode } from 'react';
import { ClosingProvider } from '@/components/navigation/closing';
import { MemberProvider } from '@/components/navigation/member';
import { SyncProvider } from '@/components/offline/sync';
import { OpenOffline } from '@/components/open-offline';

export default function PrivateLayout({ children }: { children: ReactNode }) {
  return <><OpenOffline /><MemberProvider><ClosingProvider><SyncProvider>{children}</SyncProvider></ClosingProvider></MemberProvider></>;
}
