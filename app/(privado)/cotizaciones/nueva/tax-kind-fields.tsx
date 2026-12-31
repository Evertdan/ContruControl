import { Alert } from '@/components/ui/alert';
import { answered, proposedKind, type TaxChoice, type TaxKind } from '@/core/shared/tax-kind';

const questions = [['is_housing', '¿Es para vivienda?'], ['builds_it_all', '¿Tu empresa hace la construcción o la ampliación con mano de obra y materiales?']] as const;
const kinds: Record<TaxKind, { name: string; detail: string }> = {
  general: { name: 'General', detail: 'El cliente paga el IVA de tu empresa.' },
  exempt: { name: 'Exenta', detail: 'El cliente no paga IVA. No es lo mismo que 0 %.' },
};

/** Two questions that propose the kind of VAT of a quote or a project. The person decides it. */
export function TaxKindFields({ choice, onChange }: { choice: TaxChoice; onChange: (choice: TaxChoice) => void }) {
  const { tax_kind: kind = 'general' } = choice;
  const proposed = proposedKind(choice);
  const pick = (tax_kind: TaxKind) => onChange({ ...choice, tax_kind, is_kind_by_hand: true });
  return (
    <>
      {questions.map(([name, question]) => (
        <fieldset key={name} className="cc-choices">
          <legend>{question}</legend>
          <div className="cc-options cc-options--two">
            {([['Sí', true], ['No', false]] as const).map(([label, value]) => <label key={label} className="cc-choice"><input type="radio" name={name} checked={choice[name] === value} onChange={() => onChange(answered(choice, { [name]: value }))} />{label}</label>)}
          </div>
        </fieldset>
      ))}
      <fieldset className="cc-choices">
        <legend>Tipo de IVA</legend>
        <div className="cc-options cc-options--two">
          {/* A click on the one that is already marked also chooses it. */}
          {(['general', 'exempt'] as const).map((value) => <label key={value} className="cc-choice"><input type="radio" name="tax_kind" value={value} checked={kind === value} onClick={() => pick(value)} onChange={() => pick(value)} />{kinds[value].name}</label>)}
        </div>
        <p className="cc-note" aria-live="polite">{proposed && proposed !== kind ? `Por tus respuestas, proponemos «${kinds[proposed].name}». Tú decides el tipo.` : kinds[kind].detail}</p>
      </fieldset>
      {kind === 'exempt' && <LicenceTip />}
    </>
  );
}

export const LicenceTip = () => <Alert tone="info">Recomendamos adjuntar la licencia de construcción al expediente de la obra.</Alert>;
