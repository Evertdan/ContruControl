import { LogoImage } from './logo';

type Shown = Partial<Record<'name' | 'rfc' | 'phone' | 'address' | 'document_header_text' | 'document_footer_text' | 'document_primary_color', string | null>>;

/** How the company looks at the top and at the bottom of its documents, with what is written and not saved yet. */
export function DocumentPreview({ company, logoId }: { company: Shown; logoId: string | null }) {
  const contact = [company.rfc && `RFC: ${company.rfc}`, company.phone, company.address].filter(Boolean).join(' · ');
  return (
    <section className="cc-paper" aria-label="Vista previa de tus documentos">
      <span className="cc-paper__band" aria-hidden="true" style={{ background: company.document_primary_color ?? undefined }} />
      <div className="cc-logo">
        {logoId && <LogoImage id={logoId} />}
        <div>
          <strong>{company.name}</strong>
          {contact && <p className="cc-note">{contact}</p>}
        </div>
      </div>
      {company.document_header_text && <p>{company.document_header_text}</p>}
      <div className="cc-paper__lines" aria-hidden="true" style={{ borderColor: company.document_primary_color ?? undefined }}><span /><span /><span /></div>
      {/* The same words that the PDF uses when there are none. */}
      <p className="cc-note">{[company.phone, company.document_footer_text || 'Gracias por su confianza'].filter(Boolean).join(' · ')}</p>
    </section>
  );
}
