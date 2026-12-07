import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { request } from "@/app/lib/api";
import { useAuth } from "@/app/contexts/AuthContext";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";

const when = (value?: string | null) => (value ? new Date(value).toLocaleString() : "—");
const money = (value: number, currency: string) => `${currency === "CAD" ? "CA$" : "$"}${Number(value).toFixed(2)}`;

interface RoleRequest { id: string; requestedBy: string; targetId: string; role: string; status: string; note: string; createdAt: string; decidedAt: string | null }

// Maker-checker: granting super-admin rights is only a request until a DIFFERENT super admin approves it.
export function RoleRequestsPanel() {
  const { user } = useAuth();
  const [requests, setRequests] = useState<RoleRequest[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const [r, u] = await Promise.all([
        request<{ requests: RoleRequest[] }>("/api/admin/console/role-requests"),
        request<{ users: { id: string; fullName: string }[] }>("/api/admin/console/reviews").catch(() => ({ users: [] })),
      ]);
      setRequests(r.requests);
      setNames(Object.fromEntries(u.users.map((x) => [x.id, x.fullName])));
    } catch {
      setRequests([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decide(id: string, decision: "approved" | "rejected") {
    setBusy(id);
    try {
      const result = await request<{ message: string }>(`/api/admin/console/role-requests/${id}/decision`, { method: "POST", body: JSON.stringify({ decision }) });
      toast.success(result.message);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not record the decision.");
    } finally {
      setBusy("");
    }
  }

  const pending = (requests ?? []).filter((r) => r.status === "pending");
  const history = (requests ?? []).filter((r) => r.status !== "pending").slice(0, 5);
  const who = (id: string) => names[id] || `${id.slice(0, 8)}…`;
  return (
    <Card className="p-5 rounded-none space-y-3" data-testid="role-requests">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-sm">Super-admin approvals (dual control)</h3>
          <p className="text-xs text-muted-foreground">Granting super-admin rights needs a second super admin. You cannot approve your own request.</p>
        </div>
        <Badge variant="outline" className="rounded-none">{pending.length} pending</Badge>
      </div>
      {requests === null && <p className="text-sm text-muted-foreground">Loading…</p>}
      {requests !== null && pending.length === 0 && <p className="text-sm text-muted-foreground">No requests are waiting for approval.</p>}
      {pending.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border p-3 text-sm">
          <div>
            <p><strong>{who(r.targetId)}</strong> → Super admin</p>
            <p className="text-xs text-muted-foreground">Requested by {who(r.requestedBy)} on {when(r.createdAt)}</p>
          </div>
          {r.requestedBy === user?.id ? (
            <Badge variant="outline" className="rounded-none">Waiting for another super admin</Badge>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" disabled={busy === r.id} onClick={() => decide(r.id, "approved")}>Approve</Button>
              <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => decide(r.id, "rejected")}>Reject</Button>
            </div>
          )}
        </div>
      ))}
      {history.length > 0 && (
        <div className="pt-2 border-t">
          <p className="text-xs font-semibold mb-1">Recent decisions</p>
          {history.map((r) => <p key={r.id} className="text-xs text-muted-foreground">{who(r.targetId)}: {r.status} on {when(r.decidedAt)}</p>)}
        </div>
      )}
    </Card>
  );
}

interface Balance { advisorId: string; advisorName: string; advisorEmail: string; currency: string; balance: number; payable: boolean }
interface Payout { id: string; advisorId: string; amount: number; currency: string; status: string; reference: string; createdAt: string; paidAt: string | null }

// Finance: who is owed money, create payouts, and record when they are paid.
export function PayoutsPanel() {
  const [balances, setBalances] = useState<Balance[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [info, setInfo] = useState({ payoutMinimum: 0, platformFeePercent: 0 });
  const [busy, setBusy] = useState("");
  const [allowed, setAllowed] = useState(true);

  const load = useCallback(async () => {
    try {
      const [b, p] = await Promise.all([
        request<{ balances: Balance[]; payoutMinimum: number; platformFeePercent: number }>("/api/admin/payouts/balances"),
        request<{ payouts: Payout[] }>("/api/admin/payouts"),
      ]);
      setBalances(b.balances); setPayouts(p.payouts); setInfo({ payoutMinimum: b.payoutMinimum, platformFeePercent: b.platformFeePercent });
    } catch { setAllowed(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!allowed) return null;

  const nameOf = (id: string) => balances.find((b) => b.advisorId === id)?.advisorName || `${id.slice(0, 8)}…`;
  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try { await fn(); toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "The action failed."); }
    finally { setBusy(""); }
  }
  return (
    <Card className="p-5 rounded-none space-y-4" data-testid="payouts-panel">
      <div>
        <h3 className="font-semibold text-sm">Advisor earnings and payouts</h3>
        <p className="text-xs text-muted-foreground">
          Earnings are the pre-tax price less the platform fee ({info.platformFeePercent}%), reduced by refunds and disputes. Minimum payout: {info.payoutMinimum}.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Advisor</th><th>Balance</th><th /></tr></thead>
          <tbody>
            {balances.length === 0 && <tr><td colSpan={3} className="py-2 text-muted-foreground">No advisor earnings yet.</td></tr>}
            {balances.map((b) => (
              <tr key={`${b.advisorId}${b.currency}`} className="border-t">
                <td className="py-1.5">{b.advisorName || b.advisorEmail || b.advisorId}</td>
                <td>{money(b.balance, b.currency)}</td>
                <td className="text-right">
                  <Button size="sm" variant="outline" disabled={!b.payable || busy === b.advisorId}
                    title={b.payable ? "Create a payout for the full balance" : "Below the minimum payout"}
                    onClick={() => run(b.advisorId, () => request("/api/admin/payouts", { method: "POST", body: JSON.stringify({ advisorId: b.advisorId, currency: b.currency }) }), "Payout created.")}>
                    Pay out balance
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {payouts.length > 0 && (
        <div className="overflow-x-auto">
          <p className="text-xs font-semibold mb-1">Payouts</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Advisor</th><th>Amount</th><th>Status</th><th>Created</th><th /></tr></thead>
            <tbody>
              {payouts.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-1.5">{nameOf(p.advisorId)}</td>
                  <td>{money(p.amount, p.currency)}</td>
                  <td><Badge variant="outline" className="rounded-none">{p.status}</Badge>{p.reference && <span className="ml-2 text-xs text-muted-foreground">{p.reference}</span>}</td>
                  <td>{when(p.createdAt)}</td>
                  <td className="text-right space-x-2">
                    {p.status === "pending" && (
                      <>
                        <Button size="sm" disabled={busy === p.id} onClick={() => {
                          const reference = window.prompt("Payment reference (for example the e-transfer or bank reference):", "");
                          if (reference === null) return;
                          run(p.id, () => request(`/api/admin/payouts/${p.id}/settle`, { method: "POST", body: JSON.stringify({ status: "paid", reference }) }), "Marked as paid.");
                        }}>Mark paid</Button>
                        <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => run(p.id, () => request(`/api/admin/payouts/${p.id}/settle`, { method: "POST", body: JSON.stringify({ status: "cancelled" }) }), "Payout cancelled; balance restored.")}>Cancel</Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
