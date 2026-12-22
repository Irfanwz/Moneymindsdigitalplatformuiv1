import express, { Router } from "express";
import { canSelfJoinGroup } from "../groupAccess.js";
import { config, isStripeConfigured } from "../config.js";
import { sendPaymentReceiptEmail } from "../email.js";
import { createAuthenticate, requirePermission, requireAdmin } from "../middleware/auth.js";
import { validate, checkoutSchema, createIntentSchema } from "../schemas.js";
import { paginate, trimText } from "../utils.js";
import { advisorNet, CANADIAN_TAX, computeQuote, nextPeriod, renewalOpen, round2, toCents } from "../billing.js";

const ITEM_TYPES = ["group_join", "group_monthly", "training"];
const err = (message, status) => Object.assign(new Error(message), { status });
const money = (amount, currency) => `${currency === "CAD" ? "CA$" : "$"}${Number(amount).toFixed(2)}`;

export function createPaymentsRouter(store) {
  const router = Router();
  const authenticate = createAuthenticate(store);

  // Helper to resolve the pre-tax item price
  async function resolveAmount(itemType, itemId, user) {
    if (itemType === "training") {
      const training = await store.findTrainingById(itemId);
      if (!training) throw err("Training not found.", 404);
      if (training.type !== "paid") throw err("This training is free.", 400);
      if (training.enrolled >= training.capacity) throw err("This training is full.", 409);
      return Number(training.price);
    }
    const group = await store.findGroupById(itemId);
    if (!group) throw err("Group not found.", 404);
    if (!await canSelfJoinGroup(store, user, group)) throw err("This private group requires an invitation.", 403);
    if (!group.isPaid) throw err("This group is free.", 400);
    if (itemType === "group_join" && !(parseFloat(group.joiningFee || "0") > 0) && parseFloat(group.monthlyFee || "0") > 0)
      throw err("This group has no joining fee. It is billed monthly: choose the monthly plan (group_monthly).", 400);
    return parseFloat(itemType === "group_join" ? group.joiningFee || "0" : group.monthlyFee || "0");
  }

  // Decides whether this account may buy (or renew) the item right now.
  // Monthly plans can be renewed once the current period is within the renewal window or has ended.
  async function purchaseGate(userId, itemType, itemId) {
    if (itemType === "group_monthly") {
      const sub = await store.getSubscriptionStatus(userId, itemId);
      if (sub.active && !renewalOpen(sub.periodEnd))
        return { blocked: true, message: `Your subscription is active until ${new Date(sub.periodEnd).toISOString().slice(0, 10)}. You can renew within ${config.renewalWindowDays} days of that date.`, previousEnd: sub.periodEnd };
      return { blocked: false, previousEnd: sub.active ? sub.periodEnd : null };
    }
    return { blocked: await store.hasActivePayment(userId, itemType, itemId), message: "You have already paid for this item.", previousEnd: null };
  }

  // One price calculation shared by every checkout route.
  async function priceFor(req, itemType, itemId) {
    const subtotal = await resolveAmount(itemType, itemId, req.currentUser);
    if (!Number.isFinite(subtotal) || subtotal <= 0) throw err("This item does not have a valid payable amount.", 400);
    return computeQuote({ subtotal, currency: config.paymentCurrency, province: trimText(req.body?.province) });
  }

  const quoteMetadata = (quote) => ({
    subtotalCents: String(toCents(quote.subtotal)), taxCents: String(toCents(quote.taxAmount)),
    taxLabel: quote.taxLabel, taxRate: String(quote.taxRate), province: quote.province,
  });

  async function savePayment(input) {
    const { billing, ...checkout } = input;
    const previous = checkout.itemType === "group_monthly" ? await store.getSubscriptionStatus(checkout.userId, checkout.itemId) : null;
    const result = await store.recordCheckout(checkout);
    if (result.created) {
      try {
        const period = checkout.itemType === "group_monthly" ? nextPeriod(previous?.periodEnd) : { periodStart: null, periodEnd: null };
        const subtotal = billing?.subtotal ?? Number(checkout.amount);
        await store.finalizeCheckout(result.payment, {
          ...period, subtotal, taxAmount: billing?.taxAmount ?? 0, taxRate: billing?.taxRate ?? 0,
          taxLabel: billing?.taxLabel ?? "", province: billing?.province ?? "", advisorNet: advisorNet(subtotal),
        });
        Object.assign(result.payment, period);
      } catch (error) {
        // The purchase itself is committed; surface the bookkeeping problem for follow-up.
        console.error("Payment bookkeeping failed", { paymentId: result.payment.id, name: error.name });
      }
      try {
        await store.createNotification(checkout.userId, {
          title: "Payment Successful",
          message: `Your payment of ${money(checkout.amount, checkout.currency)} has been recorded.`,
          type: "success",
        });
      } catch { /* Non-critical; payment and access are already committed. */ }
      try {
        const payer = await store.findUserById(checkout.userId);
        if (payer) await sendPaymentReceiptEmail(payer.email, payer.fullName, Number(checkout.amount), checkout.itemType.replace(/_/g, " "));
      } catch { /* Non-critical */ }
    }
    return result.payment;
  }

  async function settleIntent(intent, expectedUserId) {
    const { userId, itemType, itemId, expectedAmount, subtotalCents, taxCents, taxLabel, taxRate, province } = intent.metadata || {};
    if (
      intent.status !== "succeeded" || !userId || !ITEM_TYPES.includes(itemType) || !itemId ||
      intent.currency !== config.paymentCurrency.toLowerCase() ||
      !Number.isFinite(intent.amount_received) || intent.amount_received <= 0 ||
      Number(expectedAmount) !== intent.amount_received ||
      (expectedUserId && userId !== expectedUserId)
    ) throw err("The payment has not been confirmed for this purchase.", 400);
    const total = intent.amount_received / 100;
    const billing = subtotalCents !== undefined
      ? { subtotal: Number(subtotalCents) / 100, taxAmount: Number(taxCents || 0) / 100, taxLabel: taxLabel || "", taxRate: Number(taxRate || 0), province: province || "" }
      : { subtotal: total, taxAmount: 0, taxLabel: "", taxRate: 0, province: "" };
    return savePayment({ userId, itemType, itemId, amount: total, currency: config.paymentCurrency, transactionRef: intent.id, billing });
  }

  // Stripe collects the card details on its hosted checkout, never in our form.
  router.post("/checkout-session", authenticate, validate(createIntentSchema), async (req, res, next) => {
    try {
      const { itemType, itemId } = req.body;
      const gate = await purchaseGate(req.auth.userId, itemType, itemId);
      if (gate.blocked) return res.status(409).json({ message: gate.message || "You already have a completed payment for this item." });
      const quote = await priceFor(req, itemType, itemId);
      if (!isStripeConfigured) {
        if (config.nodeEnv === "production") return res.status(503).json({ message: "Online payments are temporarily unavailable. Please contact support." });
        return res.json({ simulated: true, amount: quote.total, subtotal: quote.subtotal, tax: quote.taxAmount, taxLabel: quote.taxLabel, currency: quote.currency });
      }
      const { default: Stripe } = await import("stripe");
      const stripe = new Stripe(config.stripeSecretKey);
      const item = itemType === "training" ? await store.findTrainingById(itemId) : await store.findGroupById(itemId);
      const cents = toCents(quote.total);
      const metadata = { source: "moneyminds", userId: req.auth.userId, itemType, itemId, expectedAmount: String(cents), ...quoteMetadata(quote) };
      const origin = new URL(config.clientOrigin).origin;
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          client_reference_id: req.auth.userId,
          customer_email: req.currentUser.email,
          line_items: [{ quantity: 1, price_data: { currency: quote.currency.toLowerCase(), unit_amount: cents, product_data: { name: `${item.title || item.name}${quote.taxAmount ? ` (incl. ${quote.taxLabel})` : ""}` } } }],
          metadata,
          payment_intent_data: { metadata },
          success_url: `${origin}/payments/complete?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/payments/complete?cancelled=1`,
        },
        { idempotencyKey: `purchase:${req.auth.userId}:${itemType}:${itemId}:${cents}:${new Date().toISOString().slice(0, 10)}` },
      );
      res.json({ url: session.url, simulated: false });
    } catch (error) { next(error); }
  });

  router.post("/checkout-session/confirm", authenticate, async (req, res, next) => {
    try {
      if (!isStripeConfigured) return res.status(503).json({ message: "The payment provider is not configured." });
      const sessionId = trimText(req.body?.sessionId);
      if (!/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) return res.status(400).json({ message: "A valid checkout session is required." });
      const { default: Stripe } = await import("stripe");
      const stripe = new Stripe(config.stripeSecretKey);
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.metadata?.userId !== req.auth.userId) return res.status(403).json({ message: "This checkout belongs to another account." });
      if (session.payment_status !== "paid" || !session.payment_intent)
        return res.status(409).json({ message: "Payment is still pending. Refresh after the provider confirms it." });
      const intent = await stripe.paymentIntents.retrieve(typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent.id);
      res.json({ payment: await settleIntent(intent, req.auth.userId) });
    } catch (error) { next(error); }
  });

  // Create Stripe PaymentIntent (or return simulated flag)
  router.post("/create-intent", authenticate, validate(createIntentSchema), async (req, res, next) => {
    try {
      const itemType = trimText(req.body?.itemType);
      const itemId = trimText(req.body?.itemId);
      if (!ITEM_TYPES.includes(itemType)) return res.status(400).json({ message: "Invalid payment type." });
      if (!itemId) return res.status(400).json({ message: "Item ID is required." });
      const gate = await purchaseGate(req.auth.userId, itemType, itemId);
      if (gate.blocked) return res.status(400).json({ message: gate.message });
      let quote;
      try { quote = await priceFor(req, itemType, itemId); }
      catch (e) { return res.status(e.status || 400).json({ message: e.message }); }
      if (!isStripeConfigured) {
        if (config.nodeEnv === "production") return res.status(503).json({ message: "Payments are unavailable until the payment provider is configured." });
        return res.json({ clientSecret: null, simulated: true, amount: quote.total, subtotal: quote.subtotal, tax: quote.taxAmount, taxLabel: quote.taxLabel, currency: quote.currency.toLowerCase(), message: "Stripe not configured. Payment will be simulated." });
      }
      const { default: Stripe } = await import("stripe");
      const stripe = new Stripe(config.stripeSecretKey);
      const cents = toCents(quote.total);
      const intent = await stripe.paymentIntents.create({
        amount: cents, currency: quote.currency.toLowerCase(),
        metadata: { source: "moneyminds", userId: req.auth.userId, itemType, itemId, expectedAmount: String(cents), ...quoteMetadata(quote) },
      });
      res.json({ clientSecret: intent.client_secret, amount: quote.total, currency: quote.currency.toLowerCase(), simulated: false });
    } catch (error) { next(error); }
  });

  // Complete payment after Stripe confirmation (or simulation)
  router.post("/checkout", authenticate, validate(checkoutSchema), async (req, res, next) => {
    try {
      const itemType = trimText(req.body?.itemType);
      const itemId = trimText(req.body?.itemId);
      const stripePaymentIntentId = trimText(req.body?.stripePaymentIntentId);
      if (!ITEM_TYPES.includes(itemType)) return res.status(400).json({ message: "Invalid payment type." });
      if (!itemId) return res.status(400).json({ message: "Item ID is required." });

      const gate = await purchaseGate(req.auth.userId, itemType, itemId);
      if (gate.blocked) return res.status(400).json({ message: gate.message });

      let quote;
      try { quote = await priceFor(req, itemType, itemId); }
      catch (e) { return res.status(e.status || 400).json({ message: e.message }); }

      let transactionId;
      if (isStripeConfigured) {
        if (!stripePaymentIntentId) return res.status(400).json({ message: "A confirmed payment provider reference is required." });
        const { default: Stripe } = await import("stripe");
        const stripe = new Stripe(config.stripeSecretKey);
        const intent = await stripe.paymentIntents.retrieve(stripePaymentIntentId);
        if (intent.status !== "succeeded") return res.status(400).json({ message: "Payment has not been completed." });
        if (
          intent.metadata?.userId !== req.auth.userId || intent.metadata?.itemType !== itemType || intent.metadata?.itemId !== itemId ||
          intent.currency !== quote.currency.toLowerCase() || intent.amount_received !== toCents(quote.total)
        ) return res.status(400).json({ message: "The payment does not match this account, item and amount." });
        transactionId = intent.id;
      } else {
        if (config.nodeEnv === "production") return res.status(503).json({ message: "Payments are unavailable until the payment provider is configured." });
        transactionId = `SIM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }

      const completed = await savePayment({
        userId: req.auth.userId, itemType, itemId, amount: quote.total, currency: quote.currency, transactionRef: transactionId,
        billing: { subtotal: quote.subtotal, taxAmount: quote.taxAmount, taxRate: quote.taxRate, taxLabel: quote.taxLabel, province: quote.province },
      });
      res.status(201).json({ message: "Payment successful.", payment: completed });
    } catch (error) { next(error); }
  });

  const refOf = (object) => (typeof object?.payment_intent === "string" ? object.payment_intent : object?.payment_intent?.id);
  async function tell(userId, title, message, type) {
    try { await store.createNotification(userId, { title, message, type }); } catch { /* non-critical */ }
  }

  // Stripe webhook
  router.post("/webhook", express.raw({ type: "application/json" }), async (req, res, next) => {
    if (!isStripeConfigured) return res.status(200).json({ received: true });
    try {
      const { default: Stripe } = await import("stripe");
      const stripe = new Stripe(config.stripeSecretKey);
      const sig = req.headers["stripe-signature"];
      let event;
      try { event = stripe.webhooks.constructEvent(req.body, sig, config.stripeWebhookSecret); }
      catch { return res.status(400).json({ message: "Webhook signature verification failed." }); }

      if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
        const session = event.data.object;
        if (session.metadata?.source === "moneyminds" && session.payment_status === "paid" && session.payment_intent) {
          const intent = await stripe.paymentIntents.retrieve(typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent.id);
          await settleIntent(intent);
        }
      } else if (event.type === "payment_intent.succeeded" && event.data.object.metadata?.source === "moneyminds") {
        await settleIntent(event.data.object);
      }

      if (event.type === "payment_intent.payment_failed") {
        const intent = event.data.object;
        const { userId, itemType, itemId } = intent.metadata || {};
        if (userId) await tell(userId, "Payment Failed", `Your payment for ${itemType || "item"} could not be processed. Please try again.`, "warning");
        console.warn(`[Stripe] Payment failed for intent ${intent.id} — user: ${userId}, item: ${itemType}/${itemId}`);
      }

      // Refunds: full refunds end access, partial refunds only reduce the advisor's earnings.
      if (event.type === "charge.refunded") {
        const charge = event.data.object;
        const result = await store.applyRefund(refOf(charge), { amountRefunded: (charge.amount_refunded || 0) / 100, amountTotal: (charge.amount || 0) / 100 });
        if (result?.changed) await tell(result.payment.userId, result.full ? "Payment refunded" : "Partial refund issued",
          result.full ? "Your payment was refunded, so access to the paid item has ended." : "A partial refund was issued for your payment.", "info");
      }
      // Chargebacks: freeze access while the dispute is open, restore it if the dispute is won.
      if (event.type === "charge.dispute.created") {
        const result = await store.applyDispute(refOf(event.data.object));
        if (result?.changed) await tell(result.payment.userId, "Payment under dispute", "Access to the paid item is paused while the card dispute is reviewed.", "warning");
      }
      if (event.type === "charge.dispute.closed") {
        const dispute = event.data.object;
        const result = await store.resolveDispute(refOf(dispute), dispute.status === "won");
        if (result?.changed) await tell(result.payment.userId, result.won ? "Dispute resolved" : "Payment reversed",
          result.won ? "The card dispute was resolved in your favour and access is restored." : "The card dispute was not resolved in your favour, so access has ended.", result.won ? "success" : "warning");
      }

      res.json({ received: true });
    } catch (error) { next(error); }
  });

  router.get("/", authenticate, async (req, res, next) => {
    try {
      const payments = await store.listPaymentsByUser(req.auth.userId);
      const { data, pagination } = paginate(payments, req.query);
      res.json({ payments: data, ...(pagination && { pagination }) });
    } catch (error) { next(error); }
  });

  router.get("/check", authenticate, async (req, res, next) => {
    try {
      const itemType = trimText(req.query.itemType);
      const itemId = trimText(req.query.itemId);
      if (!itemType || !itemId) return res.status(400).json({ message: "itemType and itemId required." });
      const paid = await store.hasActivePayment(req.auth.userId, itemType, itemId);
      const subscription = itemType === "group_monthly" ? await store.getSubscriptionStatus(req.auth.userId, itemId) : undefined;
      res.json({
        paid,
        ...(subscription && {
          periodEnd: subscription.periodEnd ? new Date(subscription.periodEnd).toISOString() : null,
          renewalDue: !subscription.active || renewalOpen(subscription.periodEnd),
        }),
      });
    } catch (error) { next(error); }
  });

  // What the checkout screen needs to know: billing currency and the provinces we tax.
  router.get("/config", authenticate, (_req, res) => {
    res.json({
      currency: config.paymentCurrency,
      provinces: config.paymentCurrency === "CAD"
        ? Object.entries(CANADIAN_TAX).map(([code, rule]) => ({ code, label: rule.label, rate: round2(rule.parts.reduce((s, [, r]) => s + r, 0) * 10000) / 10000 }))
        : [],
      subscriptionPeriodDays: config.subscriptionPeriodDays,
    });
  });

  // Price preview (includes sales tax) so the checkout screen can show the exact total.
  router.post("/quote", authenticate, validate(createIntentSchema), async (req, res, next) => {
    try {
      const quote = await priceFor(req, req.body.itemType, req.body.itemId);
      res.json({ quote });
    } catch (error) { next(error); }
  });

  // ---- Advisor earnings (own) ----
  router.get("/earnings", authenticate, async (req, res, next) => {
    try {
      const [balances, ledger, payouts] = await Promise.all([store.getAdvisorBalances(req.auth.userId), store.listLedger(req.auth.userId), store.listPayouts({ advisorId: req.auth.userId })]);
      res.json({ balances, ledger, payouts, payoutMinimum: config.payoutMinimum, platformFeePercent: config.platformFeePercent });
    } catch (error) { next(error); }
  });

  return router;
}

// ---- Finance administration: balances and payouts ----
export function createPayoutsAdminRouter(store) {
  const router = Router();
  router.use(createAuthenticate(store), requireAdmin, requirePermission("payments"));

  router.get("/balances", async (_req, res, next) => {
    try {
      const balances = await store.listAdvisorBalances();
      res.json({ balances: balances.map((b) => ({ ...b, payable: b.balance >= config.payoutMinimum && b.balance > 0 })), payoutMinimum: config.payoutMinimum, platformFeePercent: config.platformFeePercent });
    } catch (e) { next(e); }
  });
  router.get("/", async (_req, res, next) => { try { res.json({ payouts: await store.listPayouts() }); } catch (e) { next(e); } });
  router.post("/", async (req, res, next) => {
    try {
      const advisorId = trimText(req.body?.advisorId);
      const currency = trimText(req.body?.currency).toUpperCase() || config.paymentCurrency;
      const amount = req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === "" ? null : Number(req.body.amount);
      if (!/^[0-9a-f-]{36}$/i.test(advisorId)) return res.status(400).json({ message: "A valid advisor is required." });
      if (!["USD", "CAD"].includes(currency)) return res.status(400).json({ message: "Unsupported currency." });
      if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) return res.status(400).json({ message: "Enter a valid payout amount." });
      const payout = await store.createPayout(advisorId, req.auth.userId, { amount, currency, minimum: config.payoutMinimum });
      await store.recordAuditEvent?.({ actorId: req.auth.userId, actorName: req.currentUser.fullName, action: "payout.created", targetId: advisorId, details: { payoutId: payout.id, amount: round2(payout.amount), currency } }).catch(() => {});
      await store.createNotification(advisorId, { title: "Payout scheduled", message: `A payout of ${money(payout.amount, currency)} has been scheduled.`, type: "success" }).catch(() => {});
      res.status(201).json({ payout });
    } catch (e) { next(e); }
  });
  router.post("/:id/settle", async (req, res, next) => {
    try {
      const status = trimText(req.body?.status);
      const reference = trimText(req.body?.reference).slice(0, 200);
      const payout = await store.setPayoutStatus(trimText(req.params.id), status, reference);
      await store.recordAuditEvent?.({ actorId: req.auth.userId, actorName: req.currentUser.fullName, action: `payout.${status}`, targetId: payout.advisorId, details: { payoutId: payout.id, reference } }).catch(() => {});
      res.json({ payout });
    } catch (e) { next(e); }
  });
  return router;
}
