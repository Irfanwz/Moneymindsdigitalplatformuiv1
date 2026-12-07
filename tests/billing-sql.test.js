import { afterEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, loadMigrations } from "../server/migrations/runner.js";

// Runs the REAL migration SQL (including the new billing, payout and role-request objects)
// on an isolated Postgres engine, exactly as production applies it.
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const logger = { info: vi.fn() };
let db;
afterEach(async () => { await db?.close(); db = undefined; });

async function migrated() {
  db = new PGlite();
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS");
  const schema = await read("../supabase/schema.sql");
  await db.exec(schema.match(/create table if not exists public\.platform_users[\s\S]*?\n\);/i)[0]);
  const client = { query: async (sql, params) => params ? db.query(sql, params) : (await db.exec(sql)).at(-1) };
  await applyMigrations(client, await loadMigrations(), logger);
  const user = async (name) => (await db.query("INSERT INTO platform_users(full_name,email,password_hash) VALUES ($1,$2,'x') RETURNING id", [name, `${name}@example.test`])).rows[0].id;
  return { user };
}
const fails = (promise, pattern) => expect(promise).rejects.toThrow(pattern);

describe("billing SQL on a real Postgres engine", () => {
  it("payments accept CAD, keep tax and period columns, and allow disputed status", async () => {
    const { user } = await migrated();
    const [advisor, buyer] = [await user("advisor"), await user("buyer")];
    const training = (await db.query("INSERT INTO trainings(advisor_id,title,type,price) VALUES ($1,'T','paid',50) RETURNING id", [advisor])).rows[0].id;
    const result = (await db.query("SELECT record_confirmed_checkout($1,'training',$2,56.50,'cad','pi_cad') AS r", [buyer, training])).rows[0].r;
    expect(result.created).toBe(true);
    expect(result.payment).toMatchObject({ currency: "CAD", status: "completed" });
    // Replays are idempotent and a different purchase cannot reuse the reference.
    expect((await db.query("SELECT record_confirmed_checkout($1,'training',$2,56.50,'CAD','pi_cad') AS r", [buyer, training])).rows[0].r.created).toBe(false);
    await fails(db.query("SELECT record_confirmed_checkout($1,'training',$2,10,'CAD','pi_cad')", [buyer, training]), /another purchase/);
    await fails(db.query("SELECT record_confirmed_checkout($1,'training',$2,50,'EUR','pi_eur')", [buyer, training]), /Invalid confirmed payment/);
    await db.query("UPDATE payments SET period_end=now(), tax_amount=6.50, tax_label='HST', tax_province='ON', status='disputed'");
    expect((await db.query("SELECT status,tax_label FROM payments")).rows[0]).toEqual({ status: "disputed", tax_label: "HST" });
    await fails(db.query("UPDATE payments SET status='weird'"), /payments_status_check|check/i);
  }, 60_000);

  it("a payout cannot exceed the balance, honours the minimum, and cannot be spent twice", async () => {
    const { user } = await migrated();
    const advisor = await user("advisor");
    await db.query("INSERT INTO advisor_ledger_entries(advisor_id,entry_type,amount,currency) VALUES ($1,'sale',100,'USD')", [advisor]);
    const payout = async (amount, minimum = 50) => (await db.query("SELECT create_advisor_payout($1,$1,$2,'USD',$3) AS r", [advisor, amount, minimum])).rows[0].r;
    await fails(payout(30), /below the minimum/);
    await fails(payout(500), /more than the available balance/);
    const first = await payout(60);
    expect(first.payout).toMatchObject({ status: "pending", currency: "USD" });
    expect(Number(first.balance)).toBe(40);
    await fails(payout(60), /more than the available balance/);
    const bal = async () => Number((await db.query("SELECT coalesce(sum(amount),0) AS b FROM advisor_ledger_entries WHERE advisor_id=$1", [advisor])).rows[0].b);
    expect(await bal()).toBe(40);
    // Full-balance payout when no amount is given.
    const rest = await payout(null, 10);
    expect(Number(rest.payout.amount)).toBe(40);
    expect(await bal()).toBe(0);
    await fails(payout(null, 10), /nothing to pay out/);
  }, 60_000);

  it("settling: paid is final; cancelling returns the money; neither can be repeated", async () => {
    const { user } = await migrated();
    const advisor = await user("advisor");
    await db.query("INSERT INTO advisor_ledger_entries(advisor_id,entry_type,amount,currency) VALUES ($1,'sale',100,'USD')", [advisor]);
    const make = async (amount) => (await db.query("SELECT create_advisor_payout($1,$1,$2,'USD',0) AS r", [advisor, amount])).rows[0].r.payout.id;
    const settle = async (id, status, ref = "") => (await db.query("SELECT set_advisor_payout_status($1,$2,$3) AS r", [id, status, ref])).rows[0].r;
    const bal = async () => Number((await db.query("SELECT coalesce(sum(amount),0) AS b FROM advisor_ledger_entries WHERE advisor_id=$1", [advisor])).rows[0].b);
    const a = await make(70);
    expect(await bal()).toBe(30);
    expect(await settle(a, "paid", "ETRANSFER-9")).toMatchObject({ status: "paid", reference: "ETRANSFER-9" });
    await fails(settle(a, "cancelled"), /already been settled/);
    expect(await bal()).toBe(30);
    const b = await make(30);
    expect(await bal()).toBe(0);
    await settle(b, "cancelled");
    expect(await bal()).toBe(30);
    await fails(settle(b, "paid"), /already been settled/);
    await fails(settle(a, "bogus"), /paid or cancelled/);
    await fails(settle("00000000-0000-0000-0000-000000000000", "paid"), /not found/);
  }, 60_000);

  it("the ledger enforces one sale / hold / release entry per payment and is not writable by the app roles", async () => {
    const { user } = await migrated();
    const advisor = await user("advisor"), buyer = await user("buyer");
    const payment = (await db.query("INSERT INTO payments(user_id,item_type,item_id,amount,status) VALUES ($1,'training','x',10,'completed') RETURNING id", [buyer])).rows[0].id;
    const add = (type, amount = 10) => db.query("INSERT INTO advisor_ledger_entries(advisor_id,payment_id,entry_type,amount,currency) VALUES ($1,$2,$3,$4,'USD')", [advisor, payment, type, amount]);
    await add("sale");
    await fails(add("sale"), /duplicate key|unique/i);
    await add("refund", -2); await add("refund", -3); // partial refunds may repeat
    const access = (await db.query("SELECT has_table_privilege('anon','public.advisor_ledger_entries','SELECT') AS anon, has_table_privilege('authenticated','public.advisor_payouts','SELECT') AS auth, has_table_privilege('service_role','public.advisor_ledger_entries','UPDATE') AS can_update, has_table_privilege('service_role','public.advisor_ledger_entries','DELETE') AS can_delete, has_table_privilege('service_role','public.advisor_ledger_entries','INSERT') AS can_insert")).rows[0];
    expect(access).toEqual({ anon: false, auth: false, can_update: false, can_delete: false, can_insert: true });
  }, 60_000);

  it("only one pending super-admin request per person; saved startups are unique per investor", async () => {
    const { user } = await migrated();
    const [a1, a2, target] = [await user("a1"), await user("a2"), await user("target")];
    await db.query("INSERT INTO admin_role_requests(requested_by,target_id,role) VALUES ($1,$2,'super_admin')", [a1, target]);
    await fails(db.query("INSERT INTO admin_role_requests(requested_by,target_id,role) VALUES ($1,$2,'super_admin')", [a2, target]), /duplicate key|unique/i);
    await db.query("UPDATE admin_role_requests SET status='rejected'");
    await db.query("INSERT INTO admin_role_requests(requested_by,target_id,role) VALUES ($1,$2,'super_admin')", [a2, target]);
    await db.query("INSERT INTO saved_startups(user_id,startup_id) VALUES ($1,$2)", [a1, target]);
    await fails(db.query("INSERT INTO saved_startups(user_id,startup_id) VALUES ($1,$2)", [a1, target]), /duplicate key|unique/i);
    await db.query("ALTER TABLE advisor_signals ADD COLUMN IF NOT EXISTS probe int");
    expect((await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='advisor_signals' AND column_name='conflict_disclosure'")).rows).toHaveLength(1);
  }, 60_000);
});
