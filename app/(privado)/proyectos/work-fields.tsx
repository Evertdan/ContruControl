import type { ReactNode } from 'react';
import { TextAreaField, TextField } from '@/components/ui/field';

type Work = { name: string; location: string; start_date: string; execution_days: number; description: string | null; payment_terms?: string | null };
type Props = { project?: Work; fields?: Record<string, string> | undefined; /** What only a new project has, after its location. */ children?: ReactNode };

/** What is not a number goes as it was written, so the server says what is wrong. */
export const daysOf = (written: string) => (/^\d+$/.test(written.trim()) ? Number(written) : written);

export function WorkFields({ project, fields, children }: Props) {
  const text = (name: keyof Work) => ({ name, defaultValue: project?.[name] ?? '', error: fields?.[name] });
  return (
    <>
      <TextField label="Nombre" maxLength={200} {...text('name')} />
      <TextField label="Ubicación" maxLength={300} {...text('location')} />
      <div className="cc-pair cc-pair--short cc-pair--top">
        <TextField label="Inicio" type="date" hint="Puede ser una fecha pasada." {...text('start_date')} />
        <TextField label="Días" inputMode="numeric" {...text('execution_days')} />
      </div>
      {children}
      <TextAreaField label="Condiciones de pago (opcional)" rows={2} maxLength={1000} {...text('payment_terms')} />
      <TextAreaField label="Descripción (opcional)" rows={3} maxLength={500} {...text('description')} />
    </>
  );
}
