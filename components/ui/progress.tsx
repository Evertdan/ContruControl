import { toPercent } from '@/core/shared/percent';

type Props = { label: string; /** As text, and 1 is all of it. Null when there is nothing to compare with. */ value: string | null; tone: 'done' | 'collected'; isLabelHidden?: boolean };

export function Progress({ label, value, tone, isLabelHidden = false }: Props) {
  const percent = value === null ? null : Math.round(Number(toPercent(value)));
  return (
    <div className={`cc-progress cc-progress--${tone}`}>
      {!isLabelHidden && <span className="cc-note" aria-hidden="true">{label}</span>}
      {percent === null ? <span className="cc-note">{isLabelHidden ? 'Sin presupuesto' : <><span className="cc-hidden">{label}: </span>Sin presupuesto</>}</span> : (
        <>
          <progress aria-label={label} max={100} aria-valuetext={`${percent}%`} value={Math.min(percent, 100)} />
          <strong>{percent}%</strong>
        </>
      )}
    </div>
  );
}
