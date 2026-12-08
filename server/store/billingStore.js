import { randomUUID } from "node:crypto";
import { isPaymentActive, periodEndOf, round2 } from "../billing.js";

// Billing lifecycle shared by the memory and Supabase stores: subscription periods,
// refunds and disputes, and the advisor earnings ledger with payouts.
const camel = (row) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const num = (value) => Number(value ?? 0);

export function createBillingStore(client = null, data = {}) {
  const ledger = data.ledger ?? [];   // memory / mongo mode
  const payouts = data.payouts ?? [];  // memory / mongo mode
  const nowIso = () => new Date().toISOString();
  const db = (error) => { if (error) throw error; };

  async function findPaymentByRef(ref) {
    if (!ref) return null;
    if (!client) { const p = data.payments.find((x) => x.transactionRef === ref); return p || null; }
    const { data: row, error } = await client.from("payments").select("*").eq("transaction_ref", ref).limit(1).maybeSingle();
    db(error);
    return row ? camel(row) : null;
  }
  async function updatePayment(id, patch) {
    if (!client) { Object.assign(data.payments.find((p) => p.id === id), patch, { updatedAt: nowIso() }); return; }
    const snake = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]));
    db((await client.from("payments").update({ ...snake, updated_at: nowIso() }).eq("id", id)).error);
  }
  async function advisorOfItem(itemType, itemId) {
    if (!client) {
      const list = itemType === "training" ? data.trainings : data.advisorGroups;
      return list.find((i) => i.id === itemId)?.advisorId || null;
    }
    const table = itemType === "training" ? "trainings" : "advisor_groups";
    const { data: row, error } = await client.from(table).select("advisor_id").eq("id", itemId).maybeSingle();
    db(error);
    return row?.advisor_id || null;
  }
  async function entriesFor(paymentId) {
    if (!client) return ledger.filter((e) => e.paymentId === paymentId);
    const { data: rows, error } = await client.from("advisor_ledger_entries").select("*").eq("payment_id", paymentId);
    db(error);
    return (rows || []).map(camel).map((e) => ({ ...e, amount: num(e.amount) }));
  }
  async function addEntry({ advisorId, paymentId = null, entryType, amount, currency, note = "", payoutId = null }) {
    const entry = { id: randomUUID(), advisorId, paymentId, entryType, amount: round2(amount), currency: currency || "USD", note, payoutId, createdAt: nowIso() };
    if (!client) {
      // One sale / hold / release entry per payment (mirrors the partial unique index).
      if (["sale", "dispute_hold", "dispute_release"].includes(entryType) && ledger.some((e) => e.paymentId === paymentId && e.entryType === entryType)) return null;
      ledger.push(entry);
      return entry;
    }
    const { error } = await client.from("advisor_ledger_entries").insert({ advisor_id: advisorId, payment_id: paymentId, entry_type: entryType, amount: entry.amount, currency: entry.currency, note, payout_id: payoutId });
    if (error) { if (error.code === "23505") return null; throw error; }
    return entry;
  }
  async function revokeTrainingAccess(payment) {
    if (payment.itemType !== "training") return;
    if (!client) {
      const i = data.trainingEnrollments.findIndex((e) => e.trainingId === payment.itemId && e.userId === payment.userId);
      if (i >= 0) {
        data.trainingEnrollments.splice(i, 1);
        const t = data.trainings.find((x) => x.id === payment.itemId);
        if (t && t.enrolled > 0) t.enrolled--;
      }
      return;
    }
    db((await client.from("training_enrollments").delete().eq("training_id", payment.itemId).eq("user_id", payment.userId)).error);
    const { count, error } = await client.from("training_enrollments").select("id", { count: "exact", head: true }).eq("training_id", payment.itemId);
    db(error);
    db((await client.from("trainings").update({ enrolled: count ?? 0 }).eq("id", payment.itemId)).error);
  }

  return {
    // Records tax, period and the advisor's earnings for a freshly created payment.
    async finalizeCheckout(payment, { periodStart = null, periodEnd = null, subtotal, taxAmount = 0, taxRate = 0, taxLabel = "", province = "", advisorNet = 0 }) {
      await updatePayment(payment.id, { periodStart, periodEnd, subtotal, taxAmount, taxRate, taxLabel, taxProvince: province || null });
      const advisorId = await advisorOfItem(payment.itemType, payment.itemId);
      if (advisorId && advisorNet > 0 && advisorId !== payment.userId) {
        await addEntry({ advisorId, paymentId: payment.id, entryType: "sale", amount: advisorNet, currency: payment.currency, note: `${payment.itemType} sale` });
      }
    },

    // Subscription state for a monthly group plan.
    async getSubscriptionStatus(userId, groupId) {
      const rows = client
        ? ((await client.from("payments").select("*").eq("user_id", userId).eq("item_type", "group_monthly").eq("item_id", groupId).eq("status", "completed")).data || []).map(camel)
        : data.payments.filter((p) => p.userId === userId && p.itemType === "group_monthly" && p.itemId === groupId && p.status === "completed");
      const ends = rows.filter((p) => isPaymentActive(p)).map(periodEndOf);
      return { active: ends.length > 0, periodEnd: ends.length ? Math.max(...ends) : null };
    },

    // Stripe charge.refunded: full refunds revoke access; partial refunds adjust earnings only.
    async applyRefund(transactionRef, { amountRefunded, amountTotal }) {
      const payment = await findPaymentByRef(transactionRef);
      if (!payment) return null;
      const total = num(amountTotal) || num(payment.amount);
      const full = num(amountRefunded) >= total - 0.005;
      const ratio = Math.min(1, num(amountRefunded) / total);
      const entries = await entriesFor(payment.id);
      const sale = entries.filter((e) => e.entryType === "sale").reduce((s, e) => s + num(e.amount), 0);
      const alreadyRefunded = entries.filter((e) => e.entryType === "refund").reduce((s, e) => s + num(e.amount), 0);
      const diff = round2(-sale * ratio - alreadyRefunded);
      let changed = false;
      if (diff < -0.004 && sale > 0) {
        await addEntry({ advisorId: entries.find((e) => e.entryType === "sale").advisorId, paymentId: payment.id, entryType: "refund", amount: diff, currency: payment.currency, note: full ? "Full refund" : "Partial refund" });
        changed = true;
      }
      if (full && payment.status !== "refunded") {
        await updatePayment(payment.id, { status: "refunded", refundedAmount: num(amountRefunded), refundedAt: nowIso() });
        await revokeTrainingAccess(payment);
        changed = true;
      }
      return { payment: { ...payment, status: full ? "refunded" : payment.status }, full, changed };
    },

    // Stripe charge.dispute.created: freeze access and earnings until the dispute closes.
    async applyDispute(transactionRef) {
      const payment = await findPaymentByRef(transactionRef);
      if (!payment) return null;
      if (payment.status === "disputed" || payment.status === "refunded") return { payment, changed: false };
      await updatePayment(payment.id, { status: "disputed" });
      const entries = await entriesFor(payment.id);
      const sale = entries.find((e) => e.entryType === "sale");
      if (sale) await addEntry({ advisorId: sale.advisorId, paymentId: payment.id, entryType: "dispute_hold", amount: -num(sale.amount), currency: payment.currency, note: "Chargeback dispute opened" });
      await revokeTrainingAccess(payment);
      return { payment: { ...payment, status: "disputed" }, changed: true };
    },

    // Stripe charge.dispute.closed: won restores access and earnings; lost keeps the chargeback.
    async resolveDispute(transactionRef, won) {
      const payment = await findPaymentByRef(transactionRef);
      if (!payment || payment.status !== "disputed") return payment ? { payment, changed: false } : null;
      if (won) {
        await updatePayment(payment.id, { status: "completed" });
        const sale = (await entriesFor(payment.id)).find((e) => e.entryType === "sale");
        if (sale) await addEntry({ advisorId: sale.advisorId, paymentId: payment.id, entryType: "dispute_release", amount: num(sale.amount), currency: payment.currency, note: "Dispute won" });
      } else await updatePayment(payment.id, { status: "refunded", refundedAt: nowIso() });
      return { payment: { ...payment, status: won ? "completed" : "refunded" }, changed: true, won };
    },

    // ---- Advisor earnings ledger and payouts ----
    async getAdvisorBalances(advisorId) {
      let rows;
      if (client) {
        const { data: r, error } = await client.from("advisor_ledger_entries").select("amount,currency,entry_type").eq("advisor_id", advisorId);
        db(error); rows = (r || []).map(camel);
      } else rows = ledger.filter((e) => e.advisorId === advisorId);
      const by = {};
      for (const e of rows) {
        const b = (by[e.currency] ||= { currency: e.currency, balance: 0, earned: 0, refunded: 0, paidOut: 0 });
        const a = num(e.amount);
        b.balance += a;
        if (e.entryType === "sale" || e.entryType === "dispute_release") b.earned += a;
        else if (e.entryType === "payout") b.paidOut += -a;
        else if (["refund", "dispute_hold"].includes(e.entryType)) b.refunded += -a;
      }
      return Object.values(by).map((b) => ({ ...b, balance: round2(b.balance), earned: round2(b.earned), refunded: round2(b.refunded), paidOut: round2(b.paidOut) }));
    },
    async listLedger(advisorId, limit = 200) {
      if (!client) return ledger.filter((e) => e.advisorId === advisorId).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, limit).map((e) => ({ ...e }));
      const { data: rows, error } = await client.from("advisor_ledger_entries").select("*").eq("advisor_id", advisorId).order("created_at", { ascending: false }).limit(limit);
      db(error);
      return (rows || []).map(camel).map((e) => ({ ...e, amount: num(e.amount) }));
    },
    async listAdvisorBalances() {
      let rows, names = new Map();
      if (client) {
        const { data: r, error } = await client.from("advisor_ledger_entries").select("advisor_id,amount,currency");
        db(error); rows = (r || []).map(camel);
        const ids = [...new Set(rows.map((x) => x.advisorId))];
        if (ids.length) {
          const { data: users, error: e2 } = await client.from("platform_users").select("id,full_name,email").in("id", ids);
          db(e2); for (const u of users || []) names.set(u.id, { name: u.full_name, email: u.email });
        }
      } else {
        rows = ledger;
        for (const u of data.users || []) names.set(u.id, { name: u.fullName, email: u.email });
      }
      const by = new Map();
      for (const e of rows) {
        const key = `${e.advisorId}|${e.currency}`;
        by.set(key, (by.get(key) || { advisorId: e.advisorId, currency: e.currency, balance: 0 }));
        by.get(key).balance += num(e.amount);
      }
      return [...by.values()].map((b) => ({ ...b, balance: round2(b.balance), advisorName: names.get(b.advisorId)?.name || "", advisorEmail: names.get(b.advisorId)?.email || "" })).sort((a, b) => b.balance - a.balance);
    },
    async createPayout(advisorId, creatorId, { amount = null, currency, minimum = 0 }) {
      if (client) {
        const { data: result, error } = await client.rpc("create_advisor_payout", { p_advisor: advisorId, p_creator: creatorId, p_amount: amount, p_currency: currency, p_minimum: minimum });
        if (error) throw Object.assign(new Error(error.message), { status: error.code === "P0001" ? 400 : 500 });
        return camel(result.payout);
      }
      const balance = round2(ledger.filter((e) => e.advisorId === advisorId && e.currency === currency).reduce((s, e) => s + e.amount, 0));
      const amt = amount == null ? balance : round2(amount);
      if (!(amt > 0)) fail("There is nothing to pay out.");
      if (amt > balance) fail("The payout is more than the available balance.");
      if (amt < minimum) fail(`The minimum payout is ${minimum}.`);
      const payout = { id: randomUUID(), advisorId, amount: amt, currency, status: "pending", reference: "", createdBy: creatorId, createdAt: nowIso(), paidAt: null };
      payouts.push(payout);
      ledger.push({ id: randomUUID(), advisorId, paymentId: null, entryType: "payout", amount: -amt, currency, note: "Payout requested", payoutId: payout.id, createdAt: nowIso() });
      return { ...payout };
    },
    async setPayoutStatus(payoutId, status, reference = "") {
      if (!["paid", "cancelled"].includes(status)) fail("Status must be paid or cancelled.");
      if (client) {
        const { data: result, error } = await client.rpc("set_advisor_payout_status", { p_payout: payoutId, p_status: status, p_reference: reference });
        if (error) throw Object.assign(new Error(error.message), { status: error.code === "P0001" ? 400 : 500 });
        return camel(result);
      }
      const payout = payouts.find((p) => p.id === payoutId);
      if (!payout) fail("Payout not found.", 404);
      if (payout.status !== "pending") fail("This payout has already been settled.", 409);
      payout.status = status; payout.reference = reference;
      if (status === "paid") payout.paidAt = nowIso();
      else ledger.push({ id: randomUUID(), advisorId: payout.advisorId, paymentId: null, entryType: "adjustment", amount: payout.amount, currency: payout.currency, note: "Payout cancelled", payoutId, createdAt: nowIso() });
      return { ...payout };
    },
    async listPayouts({ advisorId = null } = {}) {
      if (!client) return payouts.filter((p) => !advisorId || p.advisorId === advisorId).map((p) => ({ ...p, createdAt: p.createdAt || p.requestedAt || "" })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      let query = client.from("advisor_payouts").select("*").order("created_at", { ascending: false }).limit(500);
      if (advisorId) query = query.eq("advisor_id", advisorId);
      const { data: rows, error } = await query;
      db(error);
      return (rows || []).map(camel).map((p) => ({ ...p, amount: num(p.amount) }));
    },
  };
}
