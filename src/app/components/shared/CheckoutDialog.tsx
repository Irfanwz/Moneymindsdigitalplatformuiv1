import { useEffect, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { CreditCard, Loader2 } from "lucide-react";
import { useAuth } from "@/app/contexts/AuthContext";
import { checkout, request, checkPayment } from "@/app/lib/api";

interface CheckoutDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  itemType: "group_join" | "group_monthly" | "training";
  itemId: string;
  itemName: string;
  amount: number;
}

interface BillingConfig {
  currency: "USD" | "CAD";
  provinces: { code: string; label: string; rate: number }[];
  subscriptionPeriodDays: number;
}
interface Quote {
  currency: string;
  subtotal: number;
  taxAmount: number;
  taxLabel: string;
  total: number;
  lines: { name: string; rate: number; amount: number }[];
}

const PROVINCE_NAMES: Record<string, string> = {
  AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador",
  NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island",
  QC: "Quebec", SK: "Saskatchewan", YT: "Yukon",
};
const money = (value: number, currency: string) => `${currency === "CAD" ? "CA$" : "$"}${value.toFixed(2)}`;

export function CheckoutDialog({
  open,
  onClose,
  onSuccess,
  itemType,
  itemId,
  itemName,
  amount,
}: CheckoutDialogProps) {
  const { user, session } = useAuth();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [demo, setDemo] = useState(false),
    [billing, setBilling] = useState<BillingConfig | null>(null),
    [province, setProvince] = useState(""),
    [quote, setQuote] = useState<Quote | null>(null),
    [renewal, setRenewal] = useState<{ periodEnd: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setDemo(false);
    setQuote(null);
    setRenewal(null);
    let active = true;
    request<BillingConfig>("/api/payments/config").then((c) => active && setBilling(c)).catch(() => {});
    if (itemType === "group_monthly" && amount > 0) {
      checkPayment(session?.token || "", itemType, itemId)
        .then((r) => active && r.paid && r.renewalDue && setRenewal({ periodEnd: r.periodEnd ?? null }))
        .catch(() => {});
    }
    return () => { active = false; };
  }, [open, itemId]);

  // The exact total, including sales tax, comes from the server.
  const needsProvince = billing?.currency === "CAD" && amount > 0;
  useEffect(() => {
    if (!open || amount <= 0 || !billing) return;
    if (needsProvince && !province) { setQuote(null); return; }
    let active = true;
    request<{ quote: Quote }>("/api/payments/quote", { method: "POST", body: JSON.stringify({ itemType, itemId, province }) })
      .then((r) => active && setQuote(r.quote))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not calculate the price."));
    return () => { active = false; };
  }, [open, itemId, billing, province]);

  async function pay() {
    if (!user) return;
    if (needsProvince && !province) {
      setError("Choose your province or territory so sales tax can be calculated.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const status = amount > 0 ? await checkPayment(session?.token || "", itemType, itemId) : null;
      // Already paid and not yet due for renewal: just make sure the membership exists.
      if (status?.paid && !status.renewalDue) {
        await request(
          itemType === "training" ? `/api/trainings/${itemId}/enroll` : `/api/advisor/groups/${itemId}/join`,
          { method: "POST" },
        );
        onSuccess();
        onClose();
        return;
      }
      if (amount === 0) {
        await request(
          itemType === "training" ? `/api/trainings/${itemId}/enroll` : `/api/advisor/groups/${itemId}/join`,
          { method: "POST" },
        );
        onSuccess();
        onClose();
        return;
      }
      if (demo) {
        await checkout(session?.token || "", { itemType, itemId, paymentMethod: "card", province });
        onSuccess();
        onClose();
        return;
      }
      const result = await request<{ url?: string; simulated: boolean }>("/api/payments/checkout-session", {
        method: "POST",
        body: JSON.stringify({ itemType, itemId, province }),
      });
      if (result.simulated) {
        setDemo(true);
        return;
      }
      const url = new URL(result.url || "");
      if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com")
        throw new Error("The payment provider returned an invalid checkout link.");
      window.location.assign(url.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout could not be started.");
    } finally {
      setBusy(false);
    }
  }

  const currency = quote?.currency || billing?.currency || "USD";
  return (
    <Dialog open={open} onOpenChange={(value) => !value && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            {renewal ? "Renew subscription" : "Checkout"}
          </DialogTitle>
          <DialogDescription>{itemName}</DialogDescription>
        </DialogHeader>

        {needsProvince && (
          <div className="space-y-1.5">
            <label htmlFor="billing-province" className="text-sm font-medium">Billing province or territory</label>
            <select
              id="billing-province"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm min-h-10"
              value={province}
              onChange={(event) => { setProvince(event.target.value); setError(""); }}
            >
              <option value="">Select…</option>
              {billing!.provinces.map((p) => (
                <option key={p.code} value={p.code}>{PROVINCE_NAMES[p.code] ?? p.code} ({p.label})</option>
              ))}
            </select>
          </div>
        )}

        <div className="rounded-xl bg-muted/40 p-4 space-y-1.5">
          {quote && quote.taxAmount > 0 && (
            <>
              <div className="flex justify-between text-sm text-muted-foreground"><span>Subtotal</span><span>{money(quote.subtotal, quote.currency)}</span></div>
              {quote.lines.map((line) => (
                <div key={line.name} className="flex justify-between text-sm text-muted-foreground">
                  <span>{line.name} ({+(line.rate * 100).toFixed(3)}%)</span>
                  <span>{money(line.amount, quote.currency)}</span>
                </div>
              ))}
            </>
          )}
          <div className="flex justify-between items-center">
            <span>Total</span>
            <strong className="text-2xl">
              {currency} {(quote ? quote.total : needsProvince ? amount : amount).toFixed(2)}
              {needsProvince && !quote && <span className="ml-1 text-xs font-normal text-muted-foreground">+ tax</span>}
            </strong>
          </div>
        </div>

        {itemType === "group_monthly" && amount > 0 && (
          <p className="text-xs text-muted-foreground">
            Each payment covers {billing?.subscriptionPeriodDays ?? 30} days of access
            {renewal?.periodEnd ? `. Your current period ends ${new Date(renewal.periodEnd).toLocaleDateString()}; renewing adds a full period after that date` : ", then you can renew"}.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {amount === 0
            ? "This item is free. Confirm to get access."
            : demo
              ? "Development demo only: no money will be charged. A simulated payment will be recorded."
              : "Continue to Stripe to enter your payment details. Access is granted after Stripe confirms payment."}
        </p>
        {error && (
          <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button disabled={busy || !user} onClick={pay}>
          {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {busy
            ? "Please wait…"
            : amount === 0
              ? "Confirm free access"
              : demo
                ? "Record demo payment"
                : renewal
                  ? "Renew with secure payment"
                  : "Continue to secure payment"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
