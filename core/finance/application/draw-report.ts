import { formatDay } from '@/core/shared/dates';
import { drawCompany, drawFooters, drawTable, drawTotals, ink, margin, readable, soft, startPdf, width, type Letterhead } from '@/lib/server/pdf';

/** Raise it when the design changes: the saved PDFs are drawn again. */
export const layout = 1;

/** The first column is text, and the others are figures unless `left` says that they are text too. */
export type Section = { title?: string; columns: string[]; left?: boolean[]; rows: string[][] };
export type Report = {
  company: Letterhead; title: string; /** The project or the client. */ about: string; date: string;
  /** Who it is for, when it must not leave the company. */ tag?: string;
  sections: Section[]; notes?: string[]; total?: { label: string; cents: number };
};

export function drawReport(saved: Report, logo?: Buffer): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = startPdf(`${saved.title} · ${saved.about}`, saved.company.name);
  const { doc, done, style, room } = pdf;
  const { company, title, about, date, tag, sections, notes = [], total } = readable(doc, saved);

  const { top, end } = drawCompany(doc, company, logo);
  const right = { width: 200, align: 'right' } as const;
  style(12, ink, 'bold').text(about, margin + width - 200, top, right);
  style(9, soft).text(formatDay(date), right);
  if (tag) style(9, '#B42318', 'bold').text(tag, right);
  style(18, ink, 'bold').text(title, margin, Math.max(end, doc.y) + 24, { width }).moveDown(0.8);

  for (const [index, { title: name, columns, left, rows }] of sections.entries()) {
    if (index > 0) doc.y += 20;
    if (name) { room(110); style(12, ink, 'bold').text(name, margin, doc.y, { width }).moveDown(0.3); }
    const figure = Math.min(columns.length > 3 ? 96 : 120, (width * 0.76) / (columns.length - 1));
    const first = width - figure * (columns.length - 1);
    drawTable(pdf, columns.map((column, i) => (i === 0 ? { title: column, x: 0, width: first - 10, align: 'left' } : { title: column, x: first + figure * (i - 1) + 6, width: figure - 6, align: left?.[i] ? 'left' : 'right' })), company.color, rows);
  }
  for (const note of notes) {
    style(10, soft);
    doc.y += 12;
    room(Math.min(doc.heightOfString(note, { width }), 200));
    doc.text(note, margin, doc.y, { width });
  }
  if (total) drawTotals(pdf, company.color, [], total.cents, total.label);
  drawFooters(doc, company);
  doc.end();
  return done;
}
