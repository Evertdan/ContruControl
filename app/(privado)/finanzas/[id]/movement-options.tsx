import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import type { Detail, Receipt } from './movement-detail';

type Props = { movement: Detail; receipt?: Receipt; onClose: () => void; /** Only for who can do it. */ onAsk?: () => void; onCancel?: () => void };

/** What a phone offers behind the options of a movement. */
export function MovementOptions({ movement: { id, type, description }, receipt, onClose, onAsk, onCancel }: Props) {
  return (
    <Sheet open title={description} onClose={onClose}>
      <ul className="cc-links">
        {receipt && (
          <li>
            <Link href={`/finanzas/${id}/comprobante/${receipt.id}`}>
              <Icon name="file" /><span><strong>Ver comprobante</strong> <span className="cc-note">{receipt.name}</span></span><Icon name="chevron" />
            </Link>
          </li>
        )}
        {onAsk && (
          <li>
            <button type="button" onClick={onAsk}>
              <Icon name="tasks" /><span><strong>Pedir corrección</strong> <span className="cc-note">Escribe qué hay que corregir</span></span><Icon name="chevron" />
            </button>
          </li>
        )}
        {onCancel && (
          <li>
            <button type="button" onClick={onCancel}>
              <span className="cc-list__icon cc-tone--error"><Icon name="close" /></span><span><strong>Cancelar {type === 'expense' ? 'gasto' : 'ingreso'}</strong> <span className="cc-note">Queda en el historial</span></span><Icon name="chevron" />
            </button>
          </li>
        )}
      </ul>
    </Sheet>
  );
}
