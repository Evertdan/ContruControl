'use client';
import { Screen } from '@/components/navigation/screen';
import { SettingsTabs } from '../tabs';
import { DataCopy } from './data-copy';

/** What the owner can take, and how to leave. */
export function CompanyData() {
  return (
    <Screen title="Datos y cierre" back="/ajustes" needs="organization.export">
      <SettingsTabs />
      <DataCopy />
    </Screen>
  );
}
