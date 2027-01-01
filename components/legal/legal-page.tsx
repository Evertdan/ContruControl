import Link from 'next/link';
import { fill, type Point, type Publication, statusOf, titles } from '@/core/access/domain/legal';
import { Alert } from '../ui/alert';
import { LegalBar } from './legal-bar';

/** A public text by points, with its version. It is the same with a session and without it. */
export function LegalPage({ text: kind, points, publication, other }: { text: keyof typeof titles; points: Point[]; publication: Publication; other: { label: string; href: string } }) {
  const { heading, warning } = statusOf(publication, kind);
  return (
    <main className="cc-legal">
      <LegalBar />
      <h1>{titles[kind]}</h1>
      <p className="cc-note">{heading}</p>
      {warning && <Alert tone="warning">{warning}</Alert>}
      {points.map(({ title: name, text, list, after }, at) => (
        <section key={name}>
          <h2>{at + 1}. {name}</h2>
          {text && <p>{fill(text, publication)}</p>}
          {list && <ul>{list.map((one) => <li key={one}>{fill(one, publication)}</li>)}</ul>}
          {after && <p>{fill(after, publication)}</p>}
        </section>
      ))}
      <p className="cc-legal__other"><Link href={other.href}>{other.label}</Link></p>
    </main>
  );
}
