import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { expect, test } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';

const url = process.env.INTEGRATION_DATABASE_PREVIOUS_URL!;
const org = '00000000-0000-4000-8000-000000000001';

test('the newest migration runs on the previous version and keeps its data', { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
  const client = new pg.Client(url);
  try {
    cpSync('db/migrations', dir, { recursive: true });
    const file = join(dir, 'meta/_journal.json');
    const journal = JSON.parse(readFileSync(file, 'utf8'));
    const applied = async () => (await client.query('select count(*)::int as n from drizzle.__drizzle_migrations')).rows[0].n;
    const upTo = async (count: number) => {
      writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) }));
      await applyMigrations(url, dir);
    };
    // Before the stays of 0010, nobody ended the ones of whoever left the company.
    await upTo(10);
    await client.connect();

    await client.query("insert into organizations (id, clerk_org_id, name) values ($1, 'org_1', 'Constructora ficticia')", [org]);
    await client.query("select set_config('app.organization_id', $1, false)", [org]);
    await client.query("insert into team_members (id, organization_id, created_by, email, role) values ($1, $1, 'user', 'admin@example.com', 'admin')", [org]);

    const [client1, project, worker] = [randomUUID(), randomUUID(), randomUUID()];
    await client.query("insert into clients (id, organization_id, created_by, name, contact_name, phone) values ($2, $1, 'user', 'Cliente', 'Contacto', '5500000000')", [org, client1]);
    await client.query("insert into projects (id, organization_id, created_by, client_id, name, location, contract_cents, tax_rate, start_date, execution_days) values ($3, $1, 'user', $2, 'Casa', 'Puebla', 100, 0.16, '2026-01-05', 30)", [org, client1, project]);
    await client.query("insert into employees (id, organization_id, created_by, name, kind, category, daily_wage_cents, status, terminated_on) values ($2, $1, 'user', 'José', 'site', 'Albañil', 40000, 'terminated', '2026-01-10')", [org, worker]);
    await client.query("insert into employee_projects (id, organization_id, created_by, employee_id, project_id) values ($2, $1, 'user', $2, $3)", [org, worker, project]);

    // Rosa has a rate for her extra hours; the one of Tomás is not paid.
    const people = [['Ana', 'sick', 40000, false, null], ['Luis', 'injured', 40000, false, null], ['Rosa', 'resting', 51234, true, 6789], ['Tomás', 'active', 40000, false, 5000]];
    for (const [name, ...rest] of people) await client.query("insert into employees (id, organization_id, created_by, name, category, status, daily_wage_cents, pays_overtime, overtime_rate_cents) values ($2, $1, 'user', $3, 'Albañil', $4, $5, $6, $7)", [org, randomUUID(), name, ...rest]);

    // Another company, to know that no migration stops at the first one.
    const other = '00000000-0000-4000-8000-000000000002';
    await client.query("insert into organizations (id, clerk_org_id, name) values ($1, 'org_2', 'Otra constructora')", [other]);
    await client.query("select set_config('app.organization_id', $1, false)", [other]);
    await client.query("insert into employees (id, organization_id, created_by, name, category, daily_wage_cents, status) values ($2, $1, 'user', 'Eva', 'Albañil', 40000, 'sick')", [other, randomUUID()]);
    await client.query("select set_config('app.organization_id', $1, false)", [org]);

    // Before 0039, a delivery did not say what came over its order.
    await upTo(39);
    expect(await applied()).toBe(39);
    // 50 were ordered: 30 arrived, then 30 more, and then 5.
    const [supplier, product, place, order, line] = Array.from({ length: 5 }, () => randomUUID());
    await client.query("insert into suppliers (id, organization_id, created_by, name) values ($2, $1, 'user', 'Proveedor')", [org, supplier]);
    await client.query("insert into products (id, organization_id, created_by, supplier_id, name, unit, current_price_cents) values ($2, $1, 'user', $3, 'Cemento', 'bulto', 100)", [org, product, supplier]);
    await client.query("insert into inventory_locations (id, organization_id, created_by, name, kind) values ($2, $1, 'user', 'Bodega', 'warehouse')", [org, place]);
    await client.query("insert into purchase_orders (id, organization_id, created_by, supplier_id, location_id) values ($2, $1, 'user', $3, $4)", [org, order, supplier, place]);
    await client.query("insert into purchase_order_items (id, organization_id, created_by, order_id, product_id, product_name, unit, quantity, unit_price_cents, total_cents) values ($2, $1, 'user', $3, $4, 'Cemento', 'bulto', 50, 100, 5000)", [org, line, order, product]);
    for (const [ok, needsReview] of [[30, false], [30, true], [5, true]]) {
      const reception = randomUUID();
      await client.query("insert into receptions (id, organization_id, created_by, order_id, received_at, received_by, needs_review) values ($2, $1, 'user', $3, now(), 'user', $4)", [org, reception, order, needsReview]);
      await client.query("insert into reception_items (id, organization_id, created_by, reception_id, order_item_id, ok_quantity) values ($2, $1, 'user', $2, $3, $4)", [org, reception, line, ok]);
    }
    // Before 0041, a company did not say its hours, nor whether its wages include the rest.
    await upTo(41);
    expect(await applied()).toBe(41);
    const companies = async () => (await client.query('select id, name, tax_rate, version, updated_at from organizations order by id')).rows;
    const before = await companies();
    // Before 0042, a receipt did not keep its lines.
    await upTo(42);
    expect(await applied()).toBe(42);
    const [period, item] = [randomUUID(), randomUUID()];
    await client.query("insert into payroll_periods (id, organization_id, created_by, starts_on, ends_on, status) values ($2, $1, 'user', '2026-01-05', '2026-01-10', 'closed')", [org, period]);
    await client.query("insert into payroll_items (id, organization_id, created_by, period_id, employee_id, full_days, half_days, overtime_hours, gross_cents, net_cents) values ($2, $1, 'user', $3, $4, 1, 0, 0, 40000, 40000)", [org, item, period, worker]);
    const receipts = async () => (await client.query('select * from payroll_items')).rows;
    const receiptsBefore = await receipts();
    // Before 0043, it did not say what it paid for each day.
    await upTo(43);
    expect(await applied()).toBe(43);
    const day = randomUUID();
    const casa = (await client.query('select id from projects')).rows[0].id;
    await client.query("insert into attendance (id, organization_id, created_by, employee_id, project_id, work_date, day_fraction, daily_wage_cents, payroll_item_id) values ($2, $1, 'user', $3, $4, '2026-01-05', 1, 40000, $5)", [org, day, worker, casa, item]);
    // Before 0044, a worker only had the wage of now.
    await upTo(44);
    expect(await applied()).toBe(44);
    const workers = async () => (await client.query('select * from employees order by id')).rows;
    const workersBefore = await workers();
    // Before 0045, nobody kept the VAT of a material.
    await upTo(45);
    expect(await applied()).toBe(45);
    const material = randomUUID();
    await client.query("insert into materials (id, organization_id, created_by, name, unit, last_cost_cents) values ($2, $1, 'user', 'Cemento', 'bulto', 18500)", [org, material]);
    await client.query("insert into stock_movements (id, organization_id, created_by, material_id, type, to_location_id, quantity, unit_cost_cents, occurred_on, reason) values ($2, $1, 'user', $2, 'adjustment', $3, 10, 18500, '2026-01-10', 'Existencia inicial')", [org, material, place]);
    const stored = async () => (await client.query('select to_jsonb(m) as material, to_jsonb(s) as movement from materials m join stock_movements s on s.material_id = m.id')).rows;
    const storedBefore = await stored();
    // Before 0046, nobody said which products are fuel.
    await upTo(46);
    expect(await applied()).toBe(46);
    // Before 0047, an advance did not say how much of it was a loan.
    await upTo(47);
    expect(await applied()).toBe(47);
    await client.query("insert into salary_advances (id, organization_id, created_by, employee_id, given_on, amount_cents, recovered_cents) values ($2, $1, 'user', $3, '2026-12-30', 50000, 20000)", [org, randomUUID(), worker]);
    // Before 0048, a list did not have holidays.
    await upTo(48);
    expect(await applied()).toBe(48);
    const lists = async () => (await client.query('select id, version, updated_at, day_fraction, payroll_item_id from attendance')).rows;
    const listsBefore = await lists();
    // Before 0050, nobody kept the address of who accepted the terms.
    await upTo(50);
    expect(await applied()).toBe(50);
    await client.query("insert into auth_users (id, name, email, phone, terms_version, terms_accepted_at) values ('person', 'Ana', 'ana@ejemplo.test', '7715550100', '2026-12', now())");
    await upTo(51);
    expect(await applied()).toBe(51);
    // Before 0051, nobody knew in which session a phone turned its notices on.
    await client.query("insert into push_subscriptions (id, user_id, endpoint, p256dh, auth) values ($1, 'user', 'https://fcm.googleapis.com/1', 'x', 'x')", [randomUUID()]);
    // Before 0052, a use could not be voided.
    await upTo(52);
    expect(await applied()).toBe(52);
    const machine = randomUUID();
    await client.query("insert into equipment (id, organization_id, created_by, name, kind, ownership, monthly_cost_cents, monthly_hours, meter_unit, meter_value, maintenance_interval) values ($2, $1, 'user', 'Retro', 'machinery', 'owned', 4000000, 160, 'hours', 2508, 500)", [org, machine]);
    await client.query("insert into equipment_events (id, organization_id, created_by, equipment_id, project_id, type, occurred_on, meter_value, hours, cost_cents) values ($2, $1, 'user', $3, $4, 'usage', '2026-01-26', 2508, 8, 200000)", [org, randomUUID(), machine, casa]);
    const uses = async () => (await client.query("select to_jsonb(e) - 'voided_at' - 'voided_by' - 'void_reason' as kept, to_jsonb(e) ->> 'voided_at' as voided from equipment_events e")).rows;
    const usesBefore = await uses();
    // Before 0053, nobody knew who asked to close a company.
    await upTo(53);
    expect(await applied()).toBe(53);
    await client.query('update organizations set closure_requested_at = $2 where id = $1', [org, '2026-01-10T12:00:00Z']);
    before.splice(0, before.length, ...(await companies()));
    // Before 0054, nobody knew if an erasing had begun or if files were left.
    await upTo(54);
    expect(await applied()).toBe(54);
    await client.query("insert into closed_accounts (id, name, requested_at, requested_by) values ($1, 'Empresa borrada', now(), 'user')", [day]);
    // Before 0055, the accounts of the people stayed.
    await upTo(55);
    expect(await applied()).toBe(55);
    // Before 0056, a plan only had its state.
    await upTo(56);
    expect(await applied()).toBe(56);
    await client.query("insert into subscriptions (id, organization_id, created_by, plan, status, trial_ends_at, provider_customer_id) values ($2, $1, 'system', 'builder', 'active', '2026-02-01', 'cus_1')", [org, randomUUID()]);
    const plans = async () => (await client.query('select to_jsonb(s) as one from subscriptions s')).rows;
    const [{ one: planBefore }] = await plans();
    // Before 0057, what was kept did not say of which customer.
    await upTo(57);
    expect(await applied()).toBe(57);
    await client.query("insert into kept_billing (id, company_id, company_name, kind, record) values ($1, $1, 'Empresa borrada', 'consent', '{}')", [day]);
    await applyMigrations(url);
    // Every use of before still counts.
    expect(await uses()).toEqual(usesBefore);
    expect((await client.query("select relforcerowsecurity as forced from pg_class where relname = 'equipment_events'")).rows).toEqual([{ forced: true }]);
    expect((await client.query('select is_fuel from products')).rows).toEqual([{ is_fuel: false }]);
    expect([await lists(), (await client.query('select is_holiday from attendance')).rows]).toEqual([listsBefore, [{ is_holiday: false }]]);
    // Nobody guesses it: it is still deducted whole.
    expect((await client.query('select amount_cents::int as amount, recovered_cents::int as recovered, loan_cents, version from salary_advances')).rows).toEqual([{ amount: 50000, recovered: 20000, loan_cents: null, version: 1 }]);
    expect((await client.query('select (select count(*)::int from payroll_item_days) as days, payroll_item_id from attendance')).rows).toEqual([{ days: 0, payroll_item_id: item }]);
    expect((await client.query("select column_default, is_nullable from information_schema.columns where table_name = 'payable_payments' and column_name = 'lost_tax_cents'")).rows).toEqual([{ column_default: '0', is_nullable: 'NO' }]);
    // One that no session could silence does not stay, and the next ones may leave with their session.
    expect((await client.query('select 1 from push_subscriptions')).rows).toEqual([]);
    expect((await client.query("select confdeltype::text as on_delete from pg_constraint where conrelid = 'push_subscriptions'::regclass and contype = 'f'")).rows).toEqual([{ on_delete: 'c' }]);
    // Its cost is the same, and its VAT is not guessed.
    const [{ material: kept, movement }] = storedBefore;
    expect(await stored()).toEqual([{ material: { ...kept, last_subtotal_cents: null, last_total_cents: null }, movement: { ...movement, subtotal_cents: null, total_cents: null, is_tax_included: null } }]);
    expect((await client.query('select terms_version, terms_ip, terms_hash, accepts_promotions from auth_users')).rows).toEqual([{ terms_version: '2026-12', terms_ip: null, terms_hash: null, accepts_promotions: false }]);
    // Its closing stays with its date and without a name, so it is not erased until somebody asks again.
    expect((await client.query('select closure_requested_at as at, closure_requested_by as who from organizations where id = $1', [org])).rows).toEqual([{ at: new Date('2026-01-10T12:00:00Z'), who: null }]);
    expect((await client.query('select erasure_started_at as started from organizations where id = $1', [org])).rows).toEqual([{ started: null }]);
    // Nobody is erased by the change.
    expect((await client.query('select (select count(*)::int from auth_users) as people, (select count(*)::int from kept_acceptances) as kept')).rows).toEqual([{ people: 1, kept: 0 }]);
    // Its files are looked for once more.
    expect((await client.query('select name, files_erased_at as done from closed_accounts')).rows).toEqual([{ name: 'Empresa borrada', done: null }]);
    expect((await client.query('select kind, record from kept_billing')).rows).toEqual([{ kind: 'consent', record: {} }]);
    // The plan is the same, and nobody guesses its payments nor its consent.
    expect(await plans()).toEqual([{ one: { ...planBefore, provider_checkout_id: null, provider_checkout_url: null, checkout_consent_id: null, provider_turn: 0, hired_total_cents: null } }]);
    expect((await client.query("select count(*)::int as n from pg_class where relname in ('subscriptions', 'subscription_consents', 'subscription_payments') and relrowsecurity and relforcerowsecurity")).rows).toEqual([{ n: 3 }]);
    // Nobody guesses the lines of the receipts of before.
    expect([await receipts(), (await client.query('select 1 from payroll_item_lines')).rows]).toEqual([receiptsBefore, []]);
    expect(await applied()).toBe(journal.entries.length);
    // Everybody keeps the wage that they had, for any day.
    expect(await workers()).toEqual(workersBefore);
    const wages = async () => (await client.query('select e.name, w.starts_on::text as day, w.daily_wage_cents::int as wage, w.overtime_rate_cents::int as rate from employee_wages w join employees e on e.id = w.employee_id order by e.name')).rows;
    expect(await wages()).toEqual(
      ['Ana', 'José', 'Luis', 'Rosa', 'Tomás'].map((name) => ({ name, day: '2000-01-01', wage: name === 'Rosa' ? 51234 : 40000, rate: name === 'Rosa' ? 6789 : null })));
    expect((await client.query("select count(*)::int as n from pg_class where relname in ('employees', 'employee_wages') and relrowsecurity and relforcerowsecurity")).rows).toEqual([{ n: 2 }]);
    // Nobody answers for the companies of before, and nothing else of them changes.
    expect(await companies()).toEqual(before);
    const usual = { monday: 8, friday: 8, saturday: 6, sunday: 0, wage_includes_rest: null, wage_zone: 'general' };
    expect((await client.query('select monday_hours::float as monday, friday_hours::float as friday, saturday_hours::float as saturday, sunday_hours::float as sunday, wage_includes_rest, wage_zone from organizations')).rows).toEqual([usual, usual]);
    expect((await client.query('select count(*)::int as n from employees where wage_includes_rest is null and trade is null')).rows).toEqual([{ n: 5 }]);
    expect((await client.query('select count(*)::int as n from labor_rules')).rows).toEqual([{ n: 4 }]);
    expect((await client.query('select excess_quantity::float as excess from reception_items order by created_at')).rows).toEqual([{ excess: 0 }, { excess: 10 }, { excess: 5 }]);
    expect((await client.query("select count(*)::int as n from pg_class where relname in ('receptions', 'reception_items', 'purchase_order_items') and relforcerowsecurity")).rows).toEqual([{ n: 3 }]);
    // What was agreed before the kinds of VAT keeps its rate.
    expect((await client.query('select tax_kind, tax_rate::float as rate from projects')).rows).toEqual([{ tax_kind: 'general', rate: 0.16 }]);
    // A project of before also is a place to deliver, and once.
    expect((await client.query('select name, kind, project_id from inventory_locations where project_id is not null')).rows).toEqual([{ name: 'Casa', kind: 'project', project_id: project }]);
    // The 10 was his last day, until midnight in Mexico City.
    expect((await client.query('select removed_at from employee_projects')).rows).toEqual([{ removed_at: new Date('2026-01-11T05:59:59Z') }]);
    expect((await client.query("select count(*)::int as n from pg_class where relname in ('employees', 'employee_projects', 'projects', 'inventory_locations') and relforcerowsecurity")).rows).toEqual([{ n: 4 }]);
    // Why somebody is not available is no longer kept, and nobody else changes.
    expect((await client.query('select name, status, version, terminated_on::text as last_day from employees order by name')).rows).toEqual([
      { name: 'Ana', status: 'unavailable', version: 2, last_day: null }, { name: 'José', status: 'terminated', version: 1, last_day: '2026-01-10' }, { name: 'Luis', status: 'unavailable', version: 2, last_day: null },
      { name: 'Rosa', status: 'resting', version: 1, last_day: null }, { name: 'Tomás', status: 'active', version: 1, last_day: null },
    ]);
    await client.query("select set_config('app.organization_id', $1, false)", [other]);
    expect((await client.query('select name, status from employees where organization_id = $1', [other])).rows).toEqual([{ name: 'Eva', status: 'unavailable' }]);
    expect(await wages()).toEqual([{ name: 'Eva', day: '2000-01-01', wage: 40000, rate: null }]);
    await client.query("select set_config('app.organization_id', $1, false)", [org]);
    expect((await client.query('select email from team_members')).rows).toEqual([{ email: 'admin@example.com' }]);
  } finally {
    await client.end();
    rmSync(dir, { recursive: true });
  }
});
