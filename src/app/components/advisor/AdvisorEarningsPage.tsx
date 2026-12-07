import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Wallet } from "lucide-react";
import { Header } from "@/app/components/Header";
import { Card } from "@/app/components/ui/card";
import { Badge } from "@/app/components/ui/badge";
import { request } from "@/app/lib/api";

interface Balance { currency: string; balance: number; earned: number; refunded: number; paidOut: number }
interface Entry { id: string; entryType: string; amount: number; currency: string; note: string; createdAt: string }
interface Payout { id: string; amount: number; currency: string; status: string; reference: string; createdAt: string; paidAt: string | null }
interface Earnings { balances: Balance[]; ledger: Entry[]; payouts: Payout[]; payoutMinimum: number; platformFeePercent: number }

const money = (value: number, currency: string) => `${value < 0 ? "-" : ""}${currency === "CAD" ? "CA$" : "$"}${Math.abs(value).toFixed(2)}`;
const TYPE: Record<string, string> = { sale: "Sale", refund: "Refund", dispute_hold: "Dispute hold", dispute_release: "Dispute won", payout: "Payout", adjustment: "Adjustment" };

// The advisor's own earnings: balance, every ledger movement and the payouts made to them.
export function AdvisorEarningsPage() {
  const [data, setData] = useState<Earnings | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request<Earnings>("/api/payments/earnings").then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load earnings."));
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <Link to="/advisor/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to dashboard
        </Link>
        <div className="flex items-center gap-3">
          <Wallet className="h-6 w-6" />
          <div>
            <h1 className="text-2xl font-bold">Earnings and payouts</h1>
            <p className="text-sm text-muted-foreground">
              You earn the pre-tax price of each sale{data ? ` less the ${data.platformFeePercent}% platform fee` : ""}. Refunds and chargebacks reduce your balance.
              {data ? ` Payouts start at ${data.payoutMinimum}.` : ""}
            </p>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
        {data && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              {data.balances.length === 0 && <Card className="p-5 sm:col-span-3 text-sm text-muted-foreground">No earnings yet. Sales from your paid groups and trainings appear here.</Card>}
              {data.balances.map((b) => (
                <Card key={b.currency} className="p-5 sm:col-span-3 grid gap-4 sm:grid-cols-4">
                  <div><p className="text-xs text-muted-foreground">Available balance ({b.currency})</p><p className="text-2xl font-bold" data-testid="balance">{money(b.balance, b.currency)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Total earned</p><p className="text-lg font-semibold">{money(b.earned, b.currency)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Refunded or disputed</p><p className="text-lg font-semibold">{money(-b.refunded, b.currency)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Paid out</p><p className="text-lg font-semibold">{money(b.paidOut, b.currency)}</p></div>
                </Card>
              ))}
            </div>
            <Card className="p-5">
              <h2 className="font-semibold mb-2">Payouts</h2>
              {data.payouts.length === 0 ? <p className="text-sm text-muted-foreground">No payouts yet.</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Date</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead>
                  <tbody>{data.payouts.map((p) => (
                    <tr key={p.id} className="border-t"><td className="py-1.5">{new Date(p.createdAt).toLocaleDateString()}</td><td>{money(p.amount, p.currency)}</td><td><Badge variant="outline" className="rounded-none">{p.status}</Badge></td><td>{p.reference || "—"}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="font-semibold mb-2">Ledger</h2>
              {data.ledger.length === 0 ? <p className="text-sm text-muted-foreground">No movements yet.</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Date</th><th>Type</th><th>Note</th><th className="text-right">Amount</th></tr></thead>
                  <tbody>{data.ledger.map((e) => (
                    <tr key={e.id} className="border-t"><td className="py-1.5">{new Date(e.createdAt).toLocaleDateString()}</td><td>{TYPE[e.entryType] ?? e.entryType}</td><td>{e.note}</td><td className="text-right">{money(e.amount, e.currency)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
