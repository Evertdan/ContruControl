import { sql } from 'drizzle-orm';
import { createDatabase } from './client.ts';
import { withOrganization } from './tenant.ts';

const company = '10000000-0000-4000-8000-000000000001';
const client = '10000000-0000-4000-8000-000000000002';
const quote = '10000000-0000-4000-8000-000000000003';
const link = '10000000-0000-4000-8000-000000000004';
/** Everybody knows this link: it only opens the fictional quote of a test environment. */
const secret = 'cotizacion-de-demostracion-para-laboratorio';
export const demoToken = `${Buffer.from(company.replaceAll('-', ''), 'hex').toString('base64url')}.${secret}`;

// The quote of docs/maquetado/web/CotizacionCliente: name, unit, quantity, cost and price in cents.
const items = [
  ['Cimentación', 'm³', 25, 280_800, 351_000],
  ['Muro de block', 'm²', 240, 42_000, 52_500],
  ['Losa de concreto', 'm²', 120, 115_000, 143_750],
  ['Instalaciones', 'nivel', 2, 2_800_000, 3_500_000],
  ['Acabados', 'm²', 120, 50_000, 62_500],
] as const;

/** A fictional company with a shared quote. Running it again only renews the dates. */
export async function loadDemoData(url: string): Promise<void> {
  const db = createDatabase(url);
  try {
    await db.execute(sql`insert into organizations (id, clerk_org_id, name, phone) values (${company}, 'demo', 'Constructora López', '7715550100') on conflict (id) do nothing`);
    await withOrganization(db, company, async (tx) => {
      const base = sql`${company}, 'demo'`;
      await tx.execute(sql`insert into clients (id, organization_id, created_by, name, contact_name, phone) values (${client}, ${base}, 'Familia García', 'Ana García', '7715550101') on conflict (id) do nothing`);
      await tx.execute(sql`
        insert into quotes (id, organization_id, created_by, folio, client_id, project_name, surface_m2, levels, payment_terms, advance_rate, cost_cents, items_cents, subtotal_cents, tax_rate, tax_cents, total_cents)
        values (${quote}, ${base}, 'COT-2026-0025', ${client}, 'Casa residencial García', 120, 2, '50 % de anticipo y 50 % al finalizar', 0.5, 42500000, 53125000, 53125000, 0.16, 8500000, 61625000) on conflict (id) do nothing`);
      for (const [index, [name, unit, quantity, cost, price]] of items.entries()) {
        await tx.execute(sql`
          insert into quote_items (id, organization_id, created_by, quote_id, name, unit, quantity, unit_cost_cents, unit_price_cents, total_cents, position)
          values (${`20000000-0000-4000-8000-00000000000${index}`}, ${base}, ${quote}, ${name}, ${unit}, ${quantity}, ${cost}, ${price}, ${quantity * price}, ${index}) on conflict (id) do nothing`);
      }
      await tx.execute(sql`update quotes set expires_on = current_date + 30 where id = ${quote}`);
      await tx.execute(sql`
        insert into quote_share_links (id, organization_id, created_by, quote_id, token_hash, expires_at)
        values (${link}, ${base}, ${quote}, encode(sha256(convert_to(${secret}, 'UTF8')), 'hex'), now() + interval '30 days')
        on conflict (id) do update set expires_at = excluded.expires_at, revoked_at = null`);
    });
  } finally {
    await db.$client.end();
  }
}
