import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import RealStripe from "stripe";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createApp } from "../server/app.js";
import { config } from "../server/config.js";
import { advisorNet } from "../server/billing.js";

vi.mock("../server/config.js", async (original) => ({ ...(await original()), isStripeConfigured: true }));
vi.mock("../server/email.js", () => ({
  sendWelcomeEmail: vi.fn(), sendApprovalEmail: vi.fn(), sendRejectionEmail: vi.fn(), sendPaymentReceiptEmail: vi.fn(), sendPasswordResetEmail: vi.fn(),
}));

let app, store, advisor, buyer, training, group, stripe;

async function paidSale({ ref, itemType, item, price }) {
  const { payment } = await store.recordCheckout({ userId: buyer.id, itemType, itemId: item.id, amount: price, currency: "USD", transactionRef: ref });
  await store.finalizeCheckout(payment, { subtotal: price, advisorNet: advisorNet(price), periodStart: null, periodEnd: null });
  return payment;
}
const send = (type, object) => {
  const payload = JSON.stringify({ id: `evt_${Math.random()}`, type, data: { object } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: config.stripeWebhookSecret });
  return request(app).post("/api/payments/webhook").set("Content-Type", "application/json").set("stripe-signature", signature).send(payload);
};
const balance = async () => (await store.getAdvisorBalances(advisor.id))[0]?.balance ?? 0;
const status = async (ref) => (await store.listPaymentsByUser(buyer.id)).find((p) => p.transactionRef === ref).status;

beforeEach(async () => {
  config.stripeSecretKey = "sk_test_fixture_only";
  config.stripeWebhookSecret = "whsec_fixture_only";
  config.platformFeePercent = 0;
  stripe = new RealStripe(config.stripeSecretKey);
  store = createMemoryStore();
  advisor = await store.ensureAdminAccount({ fullName: "Advisor", email: "adv@example.test", passwordHash: "x" });
  buyer = await store.ensureAdminAccount({ fullName: "Buyer", email: "buyer@example.test", passwordHash: "x" });
  training = await store.createTraining(advisor.id, { title: "Paid course", type: "paid", price: 100, capacity: 10, topics: [], targetAudience: [], enrolled: 0 });
  group = await store.createGroup(advisor.id, { name: "Paid group", description: "d", category: "crypto", isPrivate: false, isPaid: true, joiningFee: "0", monthlyFee: "50" });
  app = createApp(store, { backgroundJobs: false });
});

describe("F-PAY-06 refunds", () => {
  it("a full refund ends access, reverses the advisor's earnings and tells the buyer", async () => {
    await paidSale({ ref: "pi_full", itemType: "training", item: training, price: 100 });
    expect(await store.listEnrollmentsByUser(buyer.id)).toHaveLength(1);
    expect(await balance()).toBe(100);
    await send("charge.refunded", { id: "ch_1", payment_intent: "pi_full", amount: 10000, amount_refunded: 10000 }).expect(200);
    expect(await status("pi_full")).toBe("refunded");
    expect(await store.listEnrollmentsByUser(buyer.id)).toHaveLength(0);
    expect((await store.findTrainingById(training.id)).enrolled).toBe(0);
    expect(await balance()).toBe(0);
    expect((await store.listNotificationsByUser(buyer.id)).some((n) => /refunded/i.test(n.title))).toBe(true);
  });

  it("a refunded subscription stops granting access to the group", async () => {
    await paidSale({ ref: "pi_sub", itemType: "group_monthly", item: group, price: 50 });
    expect(await store.hasActivePayment(buyer.id, "group_monthly", group.id)).toBe(true);
    await send("charge.refunded", { payment_intent: "pi_sub", amount: 5000, amount_refunded: 5000 }).expect(200);
    expect(await store.hasActivePayment(buyer.id, "group_monthly", group.id)).toBe(false);
  });

  it("a partial refund adjusts earnings but keeps access", async () => {
    await paidSale({ ref: "pi_part", itemType: "training", item: training, price: 100 });
    await send("charge.refunded", { payment_intent: "pi_part", amount: 10000, amount_refunded: 2500 }).expect(200);
    expect(await status("pi_part")).toBe("completed");
    expect(await store.listEnrollmentsByUser(buyer.id)).toHaveLength(1);
    expect(await balance()).toBe(75);
    // Stripe sends the cumulative amount again for the next refund; earnings follow the total, not each event.
    await send("charge.refunded", { payment_intent: "pi_part", amount: 10000, amount_refunded: 5000 }).expect(200);
    expect(await balance()).toBe(50);
  });

  it("replaying the same event changes nothing and does not notify twice", async () => {
    await paidSale({ ref: "pi_replay", itemType: "training", item: training, price: 100 });
    const event = { payment_intent: "pi_replay", amount: 10000, amount_refunded: 10000 };
    await send("charge.refunded", event).expect(200);
    await send("charge.refunded", event).expect(200);
    expect(await balance()).toBe(0);
    expect((await store.listNotificationsByUser(buyer.id)).filter((n) => /refunded/i.test(n.title))).toHaveLength(1);
  });

  it("ignores a refund for a charge that is not ours and rejects unsigned requests", async () => {
    await send("charge.refunded", { payment_intent: "pi_unknown", amount: 100, amount_refunded: 100 }).expect(200);
    await request(app).post("/api/payments/webhook").set("Content-Type", "application/json").set("stripe-signature", "bad").send("{}").expect(400);
  });
});

describe("F-PAY-06 disputes (chargebacks)", () => {
  it("opening a dispute pauses access and holds the earnings; winning restores them", async () => {
    await paidSale({ ref: "pi_won", itemType: "group_monthly", item: group, price: 50 });
    await send("charge.dispute.created", { id: "dp_1", payment_intent: "pi_won", status: "needs_response" }).expect(200);
    expect(await status("pi_won")).toBe("disputed");
    expect(await store.hasActivePayment(buyer.id, "group_monthly", group.id)).toBe(false);
    expect(await balance()).toBe(0);
    await send("charge.dispute.closed", { id: "dp_1", payment_intent: "pi_won", status: "won" }).expect(200);
    expect(await status("pi_won")).toBe("completed");
    expect(await store.hasActivePayment(buyer.id, "group_monthly", group.id)).toBe(true);
    expect(await balance()).toBe(50);
  });

  it("losing a dispute is a permanent reversal", async () => {
    await paidSale({ ref: "pi_lost", itemType: "training", item: training, price: 100 });
    await send("charge.dispute.created", { payment_intent: "pi_lost", status: "needs_response" }).expect(200);
    expect(await store.listEnrollmentsByUser(buyer.id)).toHaveLength(0);
    await send("charge.dispute.closed", { payment_intent: "pi_lost", status: "lost" }).expect(200);
    expect(await status("pi_lost")).toBe("refunded");
    expect(await balance()).toBe(0);
    expect((await store.listNotificationsByUser(buyer.id)).some((n) => /reversed/i.test(n.title))).toBe(true);
  });

  it("a duplicate dispute event holds the earnings only once", async () => {
    await paidSale({ ref: "pi_dup", itemType: "training", item: training, price: 100 });
    await send("charge.dispute.created", { payment_intent: "pi_dup" }).expect(200);
    await send("charge.dispute.created", { payment_intent: "pi_dup" }).expect(200);
    expect(await balance()).toBe(0);
  });
});
