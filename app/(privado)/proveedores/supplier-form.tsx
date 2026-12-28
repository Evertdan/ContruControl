'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { useSend } from '@/components/use-send';
import { formatPhone } from '@/core/shared/contact';

export type Supplier = Record<'id' | 'name' | 'contact_name' | 'phone', string> & Record<'email' | 'address' | 'city' | 'notes' | 'archived_at', string | null> & { categories: string[]; credit_days: number; version: number };
export const creditOf = ({ credit_days: days }: { credit_days: number }) => (days === 0 ? 'De contado' : days === 1 ? '1 día de crédito' : `${days} días de crédito`);

type Props = { supplier?: Supplier; action: string; onDone: (supplier: Supplier) => void; onReload?: () => void };
/** Without a supplier, it registers a new one. */
export function SupplierForm({ supplier, action, onDone, onReload }: Props) {
  const { busy, problem, send } = useSend();
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { categories, credit_days, ...written } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    // Something that is not a number travels as it is: the server says what is wrong.
    const body = { ...written, categories: categories!.split(',').map((one) => one.trim()).filter(Boolean), credit_days: /^\d+$/.test(credit_days!.trim()) ? Number(credit_days) : credit_days };
    const saved = supplier ? await send<Supplier>('PATCH', `/api/suppliers/${supplier.id}`, { ...body, version: supplier.version }) : await send<Supplier>('POST', '/api/suppliers', { ...body, id: newId });
    if (saved) onDone(saved);
  }
  const text = (name: 'name' | 'contact_name' | 'email' | 'city' | 'address' | 'notes') => ({ name, defaultValue: supplier?.[name] ?? '', error: problem?.fields[name] });
  return (
    <form method="post" className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Nombre" {...text('name')} />
      <TextField label="Persona de contacto" {...text('contact_name')} />
      <TextField label="Teléfono" type="tel" name="phone" hint="Lo usamos para WhatsApp." defaultValue={supplier ? formatPhone(supplier.phone) : ''} error={problem?.fields.phone} />
      <TextField label="Qué vende" name="categories" hint="Separa con comas: cemento, varilla, block." defaultValue={supplier?.categories.join(', ') ?? ''} error={problem?.fields.categories} />
      <TextField label="Días de crédito" name="credit_days" inputMode="numeric" hint="0 si pagas de contado." defaultValue={supplier?.credit_days ?? 0} error={problem?.fields.credit_days} />
      <TextField label="Correo (opcional)" type="email" {...text('email')} />
      <TextField label="Ciudad (opcional)" {...text('city')} />
      <TextField label="Dirección (opcional)" {...text('address')} />
      <TextAreaField label="Notas (opcional)" rows={3} {...text('notes')} />
      <Button type="submit" busy={busy}>{action}</Button>
    </form>
  );
}
