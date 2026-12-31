'use client';
import { useState } from 'react';
import { todayIn } from '@/core/shared/dates';
import { useMember } from './member';

/** Which day it is in the company, asked at any moment. The server compares with it, and the phone may be in another zone. */
export function useCompanyDay(): () => string {
  // A phone that was without a signal since before the zone was sent does not know it yet.
  const timezone = useMember().organization.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return () => todayIn(timezone, new Date());
}

/** The day of the company when the screen was opened. */
export function useToday(): string {
  return useState(useCompanyDay())[0];
}
