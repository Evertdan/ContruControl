import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { useToday } from '@/components/navigation/today';
import { Alert } from '@/components/ui/alert';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { monthly, type Postponed } from './subscription';

/** On the start and on the plan, for the Admins. What the phone kept stops being true on the day of the charge. */
export function PostponedCharge({ charge }: { /** A phone can keep a start from before this existed. */ charge: Postponed | null | undefined }) {
  const { organization: { role } } = useMember();
  const today = useToday();
  if (!charge || charge.day < today || !permissions['organization.close'][role]) return null;
  const { day, total_cents } = charge;
  return (
    <Alert tone="warning" action={<Link className="cc-btn cc-btn--secondary" href="/ajustes/perfil">Revisar mi correo</Link>}>
      No pudimos entregar el correo que avisa del cobro de tu plan, así que lo pospusimos. La nueva fecha es el {formatDay(day)}{total_cents === null ? '. Todavía no podemos confirmar el total.' : `: ${monthly({ total_cents })}.`}
    </Alert>
  );
}
