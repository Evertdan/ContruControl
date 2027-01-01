'use client';
import { useEffect, useId, useState } from 'react';
import { Icon } from '@/components/ui/icon';

export function LogoField({ file, onChange }: { file: File | undefined; onChange: (file: File | undefined) => void }) {
  const id = useId();
  const [preview, setPreview] = useState<string>();
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  return (
    <div className="cc-logo">
      <span className="cc-logo__box">
        {/* eslint-disable-next-line @next/next/no-img-element -- it only exists in this browser */}
        {preview ? <img src={preview} alt={`Logo elegido: ${file?.name}`} /> : <Icon name="building" size={32} />}
      </span>
      <input id={id} type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={({ target }) => { const one = target.files?.[0]; onChange(one); setPreview(one && URL.createObjectURL(one)); }} />
      <label htmlFor={id} className="cc-btn cc-btn--secondary"><Icon name="upload" />{file ? 'Cambiar logo' : 'Subir logo'}</label>
    </div>
  );
}
