'use client';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { SettingsTabs } from '../tabs';
import { CompanyFields, type CompanyData } from './company-fields';
import { Logo, type SavedLogo } from './logo';

export function Company() {
  const { organization, reload: reloadMember } = useMember();
  const { status, data, reload } = useLoad<CompanyData>('/api/settings/organization');
  const [isSaved, setIsSaved] = useState(false);
  const [logo, setLogo] = useState<SavedLogo>();
  // A new logo counts a version of the same data, so the form continues from it without losing what is written.
  const company = data && { ...data, ...(logo && logo.version > data.version && logo) };
  const canEdit = Boolean(permissions['organization.update'][organization.role]);
  return (
    <Screen title="Empresa y documentos" back="/ajustes" needs="organization.read" footer={data && canEdit && <Button type="submit" form="company">Guardar cambios</Button>}>
      <SettingsTabs />
      {isSaved && <Alert tone="success">Guardamos los datos de la empresa.</Alert>}
      {status === undefined && <LoadingList label="Cargando los datos de la empresa" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar los datos de la empresa" onRetry={reload} />}
      {data && !canEdit && <Alert tone="info">Solo un Admin puede cambiar estos datos.</Alert>}
      {company && (
        <div className="cc-company">
          <Logo company={company} canEdit={canEdit} onChange={setLogo} onReload={reload} />
          <CompanyFields key={data!.version} id="company" company={company} canEdit={canEdit} onEdit={() => setIsSaved(false)} onReload={reload} onDone={() => { setIsSaved(true); reload(); reloadMember(); }} />
        </div>
      )}
    </Screen>
  );
}
