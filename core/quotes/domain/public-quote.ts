import type { TaxKind } from '@/core/shared/tax-kind';

/** Everything that the client may see. Costs, profit and margin never leave through the public link. */
export type PublicQuote = {
  folio: string;
  company: { name: string; phone: string | null; logo_url: string | null };
  client_name: string;
  project_name: string;
  issued_on: string;
  expires_on: string;
  status: 'sent' | 'accepted' | 'rejected';
  items: { name: string; unit: string; quantity: string; unit_price_cents: number; total_cents: number }[];
  rounding_cents: number;
  subtotal_cents: number;
  tax_kind: TaxKind;
  tax_rate: string;
  tax_cents: number;
  total_cents: number;
  /** What is paid at the start, over the total: "0.5" = 50 %. */
  advance_rate: string;
  payment_terms: string | null;
  notes: string | null;
};
