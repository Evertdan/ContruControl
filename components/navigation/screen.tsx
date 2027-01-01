'use client';
import type { ReactNode } from 'react';
import { permissions, type Action } from '@/core/shared/permissions';
import { SpaceNotice } from '../offline/space-notice';
import { NoAccess } from '../ui/states';
import { ClosingNotice } from './closing';
import { AppShell } from './app-shell';
import { useMember } from './member';
import { useOnline } from './online';
import { useUnread } from './unread';

type Props = { title: string; subtitle?: string; back?: string; footer?: ReactNode; /** Beside the title of a desktop. */ action?: ReactNode; needs?: Action; children: ReactNode };

/** A private screen with its frame. `needs` says what the role must be able to do to see it. */
export function Screen({ needs, footer, action, children, ...frame }: Props) {
  const { name, organization, isOffline } = useMember();
  const unread = useUnread();
  const isCut = !useOnline() || isOffline;
  const isAllowed = !needs || Boolean(permissions[needs][organization.role]);
  return (
    <AppShell member={{ name, company: organization.name, role: organization.role, unread }} {...frame} isCut={isCut} footer={isAllowed ? footer : undefined} action={isAllowed ? action : undefined}>
      <ClosingNotice />
      <SpaceNotice />
      {isAllowed ? children : <NoAccess />}
    </AppShell>
  );
}
