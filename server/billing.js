import { config } from "./config.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Canadian sales tax by buyer province/territory (rates in effect for digital services).
// HST provinces charge one combined rate; QC charges GST and QST separately; the other
// provinces charge 5% GST. PST on digital services in BC, MB and SK is NOT applied here:
// confirm with your accountant whether you must register and collect it.
export const CANADIAN_TAX = {
  AB: { label: "GST", parts: [["GST", 0.05]] },
  BC: { label: "GST", parts: [["GST", 0.05]] },
  MB: { label: "GST", parts: [["GST", 0.05]] },
  NB: { label: "HST", parts: [["HST", 0.15]] },
  NL: { label: "HST", parts: [["HST", 0.15]] },
  NS: { label: "HST", parts: [["HST", 0.14]] },
  NT: { label: "GST", parts: [["GST", 0.05]] },
  NU: { label: "GST", parts: [["GST", 0.05]] },
  ON: { label: "HST", parts: [["HST", 0.13]] },
  PE: { label: "HST", parts: [["HST", 0.15]] },
  QC: { label: "GST+QST", parts: [["GST", 0.05], ["QST", 0.09975]] },
  SK: { label: "GST", parts: [["GST", 0.05]] },
  YT: { label: "GST", parts: [["GST", 0.05]] },
};

const bad = (message) => Object.assign(new Error(message), { status: 400 });

// Price breakdown for one purchase. USD is untaxed; CAD requires the buyer's province.
export function computeQuote({ subtotal, currency = config.paymentCurrency, province = "" }) {
  const base = round2(subtotal);
  if (!Number.isFinite(base) || base <= 0) throw bad("This item does not have a valid payable amount.");
  if (currency !== "CAD") return { currency: "USD", subtotal: base, taxAmount: 0, taxRate: 0, taxLabel: "", province: "", lines: [], total: base };
  const code = String(province || "").trim().toUpperCase();
  const rule = CANADIAN_TAX[code];
  if (!rule) throw bad("Choose the province or territory for your billing address so sales tax can be calculated.");
  const lines = rule.parts.map(([name, rate]) => ({ name, rate, amount: round2(base * rate) }));
  const taxAmount = round2(lines.reduce((sum, line) => sum + line.amount, 0));
  return { currency: "CAD", subtotal: base, taxAmount, taxRate: round2(rule.parts.reduce((s, [, r]) => s + r, 0) * 10000) / 10000, taxLabel: rule.label, province: code, lines, total: round2(base + taxAmount) };
}

export const toCents = (amount) => Math.round(round2(amount) * 100);

// ---- Subscription periods ----
export function periodEndOf(payment) {
  if (payment.periodEnd) return Date.parse(payment.periodEnd);
  // Rows created before periods existed: treat as one period from the payment date.
  return Date.parse(payment.createdAt) + config.subscriptionPeriodDays * DAY_MS;
}

export function isPaymentActive(payment, now = Date.now()) {
  if (payment.status !== "completed") return false;
  if (payment.itemType !== "group_monthly") return true; // one-off purchases do not expire
  return periodEndOf(payment) > now;
}

export function nextPeriod(previousActivePeriodEnd, now = Date.now()) {
  const start = Math.max(now, previousActivePeriodEnd || 0);
  return { periodStart: new Date(start).toISOString(), periodEnd: new Date(start + config.subscriptionPeriodDays * DAY_MS).toISOString() };
}

export function renewalOpen(periodEnd, now = Date.now()) {
  return periodEnd - now <= config.renewalWindowDays * DAY_MS;
}

// ---- Advisor earnings ----
// What the advisor earns from a sale: the pre-tax price minus the platform fee.
export function advisorNet(subtotal) {
  return round2(subtotal * (1 - config.platformFeePercent / 100));
}
