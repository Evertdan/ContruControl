import Link from 'next/link';
import { Icon, type IconName } from '@/components/ui/icon';
import { DataTable } from '@/components/ui/table';
import { formatDay } from '@/core/shared/dates';
import { money, type Movement, MovementBadge } from './movement-status';

export type ListedMovement = Movement & { project_name: string | null };

const icons: Record<string, IconName> = { payroll: 'people', salary_advance: 'people', equipment_event: 'machine' };
/** What came in has a plus, and what went out, a minus. */
export const signed = ({ type, total_cents }: Movement) => `${type === 'income' ? '+' : '−'}${money(total_cents)}`;

type Props = { rows: ListedMovement[]; caption: string; /** Where each one goes: its project, unless all are of the same one. */ place?: { header: string; of: (row: ListedMovement) => string } };
/** By day in a phone, and as a table in a desktop. */
export function MovementList({ rows, caption, place = { header: 'Obra', of: (one) => one.project_name ?? 'Sin obra' } }: Props) {
  const days = [...new Set(rows.map(({ occurred_on }) => occurred_on))];
  return (
    <>
      <div className="cc-only-phone">
        {days.map((day) => (
          <section key={day} className="cc-card cc-list" aria-label={formatDay(day)}>
            <h2>{formatDay(day)}</h2>
            <ul className="cc-links">
              {rows.filter(({ occurred_on }) => occurred_on === day).map((one) => (
                <li key={one.id}>
                  <Link href={`/finanzas/${one.id}`}>
                    <span className={`cc-list__icon cc-tone--${one.status === 'pending' ? 'warning' : 'neutral'}`}><Icon name={one.status === 'pending' ? 'clock' : (icons[one.source_type] ?? 'wallet')} size={24} /></span>
                    <span>
                      <strong>{one.description}</strong>
                      <span className="cc-note">{place.of(one)}</span>
                      {one.status !== 'approved' && <span><MovementBadge {...one} /></span>}
                    </span>
                    <strong>{signed(one)}</strong>
                    <Icon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="cc-only-desktop">
        <section className="cc-card">
          <DataTable
            caption={caption} rows={rows} rowKey={(one) => one.id} empty={null}
            columns={[
              { key: 'day', header: 'Fecha', cell: (one) => formatDay(one.occurred_on) },
              { key: 'what', header: 'Concepto', cell: (one) => <Link href={`/finanzas/${one.id}`}>{one.description}</Link> },
              { key: 'place', header: place.header, cell: place.of },
              { key: 'amount', header: 'Importe', numeric: true, cell: signed },
              { key: 'status', header: 'Estado', cell: (one) => <MovementBadge {...one} /> },
            ]}
          />
        </section>
      </div>
    </>
  );
}
