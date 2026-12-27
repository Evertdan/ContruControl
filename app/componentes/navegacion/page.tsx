import type { Metadata } from 'next';
import { AppShell } from '@/components/navigation/app-shell';
import { ModuleMenu } from '@/components/navigation/module-menu';
import { roleNames } from '@/components/navigation/modules';
import { roles } from '@/core/shared/permissions';

export const metadata: Metadata = { title: 'Navegación por rol · ContruControl', robots: { index: false } };

/** The navigation of each role with a fictional person, until CC-101 connects the real one. */
export default async function NavigationPage({ searchParams }: { searchParams: Promise<{ rol?: string | string[] }> }) {
  const { rol } = await searchParams;
  const role = roles.find((each) => roleNames[each].toLowerCase() === rol) ?? 'admin';
  const company = 'Constructora López';
  return (
    <AppShell member={{ name: 'Roberto López', company, companies: 2, role }} title="Más" subtitle={`${company} · ${roleNames[role]}`}>
      <ModuleMenu role={role} pending={5} />
    </AppShell>
  );
}
