'use client';
import type { ReactNode } from 'react';
import { permissions, type Action } from '@/core/shared/permissions';
import { NoAccess } from '../ui/states';
import { AppShell } from './app-shell';
import { useMember } from './member';

type Props = { title: string; subtitle?: string; back?: string; footer?: ReactNode; /** Beside the title of a desktop. */ action?: ReactNode; needs?: Action; children: ReactNode };

/** A private screen with its frame. `needs` says what the role must be able to do to see it. */
export function Screen({ needs, footer, action, children, ...frame }: Props) {
  const { name, organization } = useMember();
  const isAllowed = !needs || Boolean(permissions[needs][organization.role]);
  return (
    <AppShell member={{ name, company: organization.name, role: organization.role }} {...frame} footer={isAllowed ? footer : undefined} action={isAllowed ? action : undefined}>
      {isAllowed ? children : <NoAccess />}
    </AppShell>
  );
}
