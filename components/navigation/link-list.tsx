import Link from 'next/link';
import { Icon } from '../ui/icon';
import type { Destination } from './modules';

type Tone = 'primary' | 'success' | 'neutral' | 'warning' | 'error';

/** A card of links with their icon and, below the name, what each one is for. */
export function LinkList({ links, onFollow }: { links: (Destination & { tone?: Tone })[]; onFollow?: () => void }) {
  return (
    <ul className="cc-links">
      {links.map(({ label, detail, href, icon, tone = 'neutral' }) => (
        <li key={href}>
          <Link href={href} prefetch={false} onClick={onFollow}>
            <span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} size={24} /></span>
            <span><strong>{label}</strong>{detail && <span className="cc-note">{detail}</span>}</span>
            <Icon name="chevron" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
