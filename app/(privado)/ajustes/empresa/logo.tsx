'use client';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import type { CompanyData } from './company-fields';

export type SavedLogo = Pick<CompanyData, 'logo_file_id' | 'version'>;
type Props = { company: SavedLogo; canEdit: boolean; onChange: (logo: SavedLogo) => void; onReload: () => void };

export function LogoImage({ id }: { id: string | null }) {
  return (
    <span className="cc-logo__box">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private file, whose address ends */}
      {id ? <img src={`/api/files/${id}`} alt="Logo de la empresa" /> : <Icon name="building" size={32} />}
    </span>
  );
}

/** The logo is saved on its own, as soon as it is chosen: what is written in the form stays. */
export function Logo({ company, canEdit, onChange, onReload }: Props) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { busy, problem, send, forget } = useSend();
  async function save(method: 'PUT' | 'DELETE', image?: File) {
    const saved = await send<SavedLogo>(method, `/api/settings/organization/logo?version=${company.version}`, image);
    if (!saved) return;
    onChange({ logo_file_id: saved.logo_file_id, version: saved.version });
    setIsOpen(false);
  }
  return (
    <section className="cc-card" aria-label="Logo">
      <div className="cc-logo">
        <LogoImage id={company.logo_file_id} />
        {canEdit && <Button variant="secondary" onClick={() => { forget(); setIsOpen(true); }}><Icon name="upload" />{company.logo_file_id ? 'Cambiar logo' : 'Subir logo'}</Button>}
      </div>
      <p className="cc-note">Aparece en cotizaciones, estimaciones y reportes.</p>
      {isOpen && (
        <Sheet open title="Tu logo" onClose={() => { if (!busy) setIsOpen(false); }}>
          {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={() => { setIsOpen(false); onReload(); }}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
          <LogoImage id={company.logo_file_id} />
          <p>PNG, JPG o SVG de hasta 2 MB. Se ve mejor con fondo transparente.</p>
          <div className="cc-logo">
            {/* Emptied after each choice, so the same file can be tried again. */}
            <input id={id} type="file" accept="image/png,image/jpeg,image/svg+xml" disabled={busy} onChange={({ target }) => { const image = target.files?.[0]; target.value = ''; if (image) void save('PUT', image); }} />
            <label htmlFor={id} className="cc-btn cc-btn--primary"><Icon name="upload" />{busy ? 'Guardando…' : 'Elegir archivo'}</label>
            {company.logo_file_id && <Button variant="secondary" disabled={busy} onClick={() => save('DELETE')}>Quitar logo</Button>}
          </div>
        </Sheet>
      )}
    </section>
  );
}
