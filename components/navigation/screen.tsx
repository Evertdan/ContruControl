'use client';
import type { ReactNode } from 'react';
import { permissions, type Action } from '@/core/shared/permissions';
import { SpaceNotice } from '../offline/space-notice';
import { Alert } from '../ui/alert';
import { NoAccess } from '../ui/states';
import { AppShell } from './app-shell';
import { useMember } from './member';
import { useUnread } from './unread';

type Props = { title: string; subtitle?: string; back?: string; footer?: ReactNode; /** Beside the title of a desktop. */ action?: ReactNode; needs?: Action; children: ReactNode };

/** A private screen with its frame. `needs` says what the role must be able to do to see it. */
export function Screen({ needs, footer, action, children, ...frame }: Props) {
  const { name, organization, isOffline } = useMember();
  const unread = useUnread();
  const isAllowed = !needs || Boolean(permissions[needs][organization.role]);
  return (
    <AppShell member={{ name, company: organization.name, role: organization.role, unread }} {...frame} footer={isAllowed ? footer : undefined} action={isAllowed ? action : undefined}>
      {isOffline && <Alert tone="info">Sin conexión. Lo que consultas y guardas en el servidor vuelve al recuperar la señal.</Alert>}
      <SpaceNotice />
      {isAllowed ? children : <NoAccess />}
    </AppShell>
  );
}
