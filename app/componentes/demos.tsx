'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextField } from '@/components/ui/field';
import { type Column, DataTable } from '@/components/ui/table';

export function FieldErrorDemo() {
  const [value, setValue] = useState('30');
  return (
    <TextField label="Cantidad, m³" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)}
      error={Number(value) > 5 ? 'Solo quedan 5 m³ por estimar.' : undefined} />
  );
}

export function ConfirmDemo() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <div className="cc-stack">
      <div><Button variant="danger" onClick={() => setOpen(true)}>Cancelar pedido</Button></div>
      {done && <Alert tone="success">Pedido cancelado.</Alert>}
      <ConfirmDialog open={open} title="¿Cancelar el pedido PED-0042?" confirm="Cancelar pedido" onClose={() => setOpen(false)}
        onConfirm={() => { setDone(true); setOpen(false); }}>
        <p>El proveedor ya no lo entregará. No podrás recuperarlo.</p>
      </ConfirmDialog>
    </div>
  );
}

type Quote = { folio: string; client: string; total: string };
const columns: Column<Quote>[] = [
  { key: 'folio', header: 'Folio', cell: (row) => row.folio },
  { key: 'client', header: 'Cliente', cell: (row) => row.client },
  { key: 'state', header: 'Estado', cell: () => <Badge tone="info" icon="upload">Enviada</Badge> },
  { key: 'total', header: 'Total, MXN', numeric: true, cell: (row) => row.total },
];
const quotes = [
  { folio: 'COT-0001', client: 'Casa García', total: '$616,250.00' },
  { folio: 'COT-0002', client: 'Local Centro', total: '$98,600.00' },
];
export const TableDemo = () => <DataTable caption="Cotizaciones de ejemplo" columns={columns} rows={quotes} rowKey={(row) => row.folio} empty={null} />;
