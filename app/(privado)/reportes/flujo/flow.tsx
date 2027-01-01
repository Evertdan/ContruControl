'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ExportList } from '@/components/files/export-list';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/table';
import { SelectField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { expenseCategories, incomeCategories } from '@/core/finance/domain/expense';
import { monthPeriod, type Period } from '@/core/finance/domain/period';
import { profitLeavesOut } from '@/core/shared/legends';
import { ChoosePeriod, periodTitle } from '../../finanzas/period';
import { money } from '../../finanzas/movement-status';

type Part = { category: string; total_cents: number };
type Result = { id: string; name: string; contract_cents: number; cost_cents: number | null; estimated_profit_cents: number | null; margin: string | null };
type Report = Period & { cash_in_cents: number; cash_out_cents: number; flow_cents: number; advances_cents: number; collected: Part[]; spent: Part[]; projects: Result[] };

/** Without a budget there is nothing to estimate. */
const estimated = (cents: number | null) => (cents === null ? 'Sin presupuesto' : money(cents));

/** Money that came in and went out. It is never called profit: that is the result of each project, below. */
export function Flow() {
  const today = useToday();
  const [period, setPeriod] = useState<Period>(() => monthPeriod(today));
  const [project, setProject] = useState('');
  const [open, setOpen] = useState<'period' | 'pdf'>();
  const projects = useList<{ id: string; name: string }>('/api/projects', { limit: '100' });
  const { from, to } = period;
  const query = new URLSearchParams({ from, to, ...(project && { project_id: project }) });
  const { status, data, reload } = useLoad<Report>(`/api/reports/flow?${query}`);
  const share = { variant: 'secondary', disabled: !data, onClick: () => setOpen('pdf'), children: 'Compartir PDF' } as const;
  const results = data && data.projects.length > 0 ? ` y resultado de ${data.projects.length === 1 ? '1 obra' : `${data.projects.length} obras`}` : '';
  const exporting = <ExportList type="flow" title="Flujo del periodo" filters={{ from, to, project_id: project }} summary={data && `Flujo de ${money(data.flow_cents)}${results}.`} />;
  return (
    <Screen title="Flujo del periodo" subtitle={periodTitle(period)} back="/reportes" needs="project.read_costs" footer={<Button {...share} />} action={<>{exporting}<Button {...share} /></>}>
      <div className="cc-row">
        <Button variant="secondary" onClick={() => setOpen('period')}>Elegir periodo</Button>
        <SelectField label="Obra" value={project} onChange={(event) => setProject(event.target.value)}>
          <option value="">Todas las obras</option>
          {projects.rows?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
        <div className="cc-only-phone">{exporting}</div>
      </div>
      {open === 'period' && <ChoosePeriod period={period} today={today} onChange={(one) => { setPeriod(one); setOpen(undefined); }} onClose={() => setOpen(undefined)} />}
      {open === 'pdf' && <PdfSheet title="Reporte en PDF" address="/api/reports" ask={JSON.stringify({ kind: 'flow', from, to, ...(project && { project_id: project }) })} gone="No encontramos esta obra." name={`Flujo ${periodTitle(period)}`} onClose={() => setOpen(undefined)} />}
      {status === undefined && !data && <LoadingList label="Cargando el reporte" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar el reporte" onRetry={reload} />}
      {data && <Amounts report={data} />}
    </Screen>
  );
}

function Amounts({ report }: { report: Report }) {
  const { cash_in_cents, cash_out_cents, flow_cents, advances_cents, collected, spent, projects } = report;
  // The index links to the results, which are drawn only after the report arrives.
  useEffect(() => { if (window.location.hash === '#results') document.getElementById('results')?.scrollIntoView(); }, []);
  return (
    <>
      <dl className="cc-figures">
        {([['Cobrado', cash_in_cents, 'Con IVA'], ['Gastado', cash_out_cents, 'Con IVA'], ['Flujo', flow_cents, 'No es utilidad']] as const).map(([label, cents, detail]) => <div key={label} className="cc-card"><dt>{label}</dt><dd>{money(cents)}<small className="cc-note cc-block">{detail}</small></dd></div>)}
      </dl>
      {collected.length + spent.length === 0 ? <Message title="No hay movimientos en este periodo" detail="Elige otro periodo u otra obra." /> : (
        <div className="cc-columns">
          <Spent parts={spent} total={cash_out_cents} />
          <section className="cc-card cc-section" aria-labelledby="collected">
            <h2 id="collected">Qué se cobró</h2>
            {collected.length === 0 ? <p className="cc-note">Sin cobros en este periodo.</p> : (
              <dl className="cc-facts">
                {collected.map(({ category, total_cents }) => <div key={category}><dt>{(incomeCategories as Record<string, string>)[category] ?? 'Otros'}</dt><dd>{money(total_cents)}</dd></div>)}
                <div className="cc-facts__total"><dt>Total</dt><dd>{money(cash_in_cents)}</dd></div>
              </dl>
            )}
            {advances_cents > 0 && <Alert tone="info">Incluye {money(advances_cents)} de anticipos. No los tomes como utilidad: son de trabajo por hacer.</Alert>}
          </section>
        </div>
      )}
      <section className="cc-card cc-section cc-results" aria-labelledby="results">
        <h2 id="results">Resultado por obra</h2>
        <p className="cc-note">De las obras activas. El costo suma el IVA que no se recupera. No depende del periodo.</p>
        <DataTable
          caption="Resultado por obra" rows={projects} rowKey={({ id }) => id} empty={<Message title="No hay obras activas" detail="Aquí verás la utilidad estimada de cada una." />}
          columns={[
            { key: 'name', header: 'Obra', cell: ({ id, name }) => <Link href={`/proyectos/${id}`}>{name}</Link> },
            { key: 'contract', header: 'Contrato sin IVA', numeric: true, cell: (one) => money(one.contract_cents) },
            { key: 'cost', header: 'Costo estimado', numeric: true, cell: (one) => estimated(one.cost_cents) },
            { key: 'profit', header: 'Utilidad estimada', numeric: true, cell: (one) => estimated(one.estimated_profit_cents) },
            { key: 'margin', header: 'Margen', numeric: true, cell: (one) => (one.margin === null ? 'Sin presupuesto' : `${(Number(one.margin) * 100).toFixed(1)}%`) },
          ]}
        />
        {projects.some((one) => one.estimated_profit_cents !== null) && <p className="cc-note">{profitLeavesOut}</p>}
      </section>
    </>
  );
}

function Spent({ parts, total }: { parts: Part[]; total: number }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="spent">
      <h2 id="spent">En qué se gastó</h2>
      {parts.length === 0 && <p className="cc-note">Sin gastos en este periodo.</p>}
      {parts.map(({ category, total_cents }) => {
        const [name, share] = [(expenseCategories as Record<string, string>)[category] ?? 'Otros', Math.round((total_cents / total) * 100)];
        return (
          <div key={category} className="cc-progress cc-progress--stacked">
            <span className="cc-split cc-split--wrap"><span>{name}</span><strong>{money(total_cents)} · {share}%</strong></span>
            <progress aria-label={name} aria-valuetext={`${share}%`} max={100} value={Math.max(0, share)} />
          </div>
        );
      })}
    </section>
  );
}
