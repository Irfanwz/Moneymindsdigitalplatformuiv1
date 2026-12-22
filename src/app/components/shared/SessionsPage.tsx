import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Calendar, Check, Clock, Loader2, X } from "lucide-react";
import { DashboardLayout } from "@/app/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { useAuth } from "@/app/contexts/AuthContext";
import { listSessions, updateSession, type AdvisorySession, type SessionStatus } from "@/app/lib/api";

const when = (s: AdvisorySession) =>
  `${new Date(s.startsAt).toLocaleString(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${s.durationMinutes} min`;

const STATUS: Record<SessionStatus, { label: string; className: string }> = {
  requested: { label: "Waiting for reply", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
  accepted: { label: "Confirmed", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" },
  completed: { label: "Completed", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  declined: { label: "Declined", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  cancelled: { label: "Cancelled", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};

/** Advisory session requests and bookings, for advisors and the people who book them (UAT F-SES-01). */
export function SessionsPage() {
  const { user } = useAuth();
  const role = user?.currentRole ?? user?.approvedRoles?.[0] ?? "investor";
  const [sessions, setSessions] = useState<AdvisorySession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSessions((await listSessions()).sessions);
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load your sessions.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(session: AdvisorySession, action: "accept" | "decline" | "cancel") {
    if (action === "cancel" && !confirm("Cancel this session?")) return;
    setBusy(session.id);
    try {
      const result = await updateSession(session.id, action);
      toast.success(result.message);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the session.");
    } finally {
      setBusy(null);
    }
  }

  const now = Date.now();
  const byTime = (a: AdvisorySession, b: AdvisorySession) => a.startsAt.localeCompare(b.startsAt);
  const toAnswer = sessions.filter((s) => s.role === "advisor" && s.status === "requested" && Date.parse(s.startsAt) > now).sort(byTime);
  const upcoming = sessions.filter((s) => (s.status === "accepted" || (s.status === "requested" && s.role === "requester")) && Date.parse(s.startsAt) > now).sort(byTime);
  const history = sessions.filter((s) => !toAnswer.includes(s) && !upcoming.includes(s)).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const findAdvisors = role === "advisor" ? null : `/${role}/find-advisors`;

  const row = (s: AdvisorySession, actions: ReactNode) => (
    <div key={s.id} className="flex flex-wrap items-start justify-between gap-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{s.role === "advisor" ? s.requesterName : s.advisorName}</span>
          <Badge variant="secondary" className={STATUS[s.status].className}>{STATUS[s.status].label}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{when(s)}</p>
        <p className="text-sm">{s.topic}</p>
        {s.responseNote && <p className="text-xs text-muted-foreground">Note: {s.responseNote}</p>}
      </div>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
  const spinner = (s: AdvisorySession) => busy === s.id && <Loader2 className="h-4 w-4 mr-1 animate-spin" />;

  return (
    <DashboardLayout userRole={role} userName={user?.fullName ?? ""}>
      <div className="w-full space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">Sessions &amp; Bookings</h1>
            <p className="text-muted-foreground mt-1">
              {role === "advisor" ? "Session requests from investors and startups, and your confirmed sessions." : "Sessions you have requested with advisors."}
            </p>
          </div>
          {findAdvisors && <Link to={findAdvisors}><Button>Book a session with an advisor</Button></Link>}
        </div>

        {loadError && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{loadError}</p>}

        <div className="grid sm:grid-cols-3 gap-4">
          {[
            { label: role === "advisor" ? "Requests to answer" : "Waiting for reply", value: role === "advisor" ? toAnswer.length : upcoming.filter((s) => s.status === "requested").length },
            { label: "Confirmed upcoming", value: upcoming.filter((s) => s.status === "accepted").length },
            { label: "Completed", value: sessions.filter((s) => s.status === "completed").length },
          ].map((stat) => (
            <Card key={stat.label}><CardContent className="pt-6 text-center">
              <div className="text-3xl font-bold">{loading ? "…" : stat.value}</div>
              <p className="text-sm text-muted-foreground mt-2">{stat.label}</p>
            </CardContent></Card>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {role === "advisor" && (
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><Clock className="h-5 w-5" />Requests to answer</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {toAnswer.length === 0 ? <p className="text-sm text-muted-foreground">No requests waiting.</p> : toAnswer.map((s) => row(s, <>
                    <Button size="sm" onClick={() => act(s, "accept")} disabled={busy !== null}>{spinner(s)}<Check className="h-4 w-4 mr-1" />Accept</Button>
                    <Button size="sm" variant="outline" onClick={() => act(s, "decline")} disabled={busy !== null}><X className="h-4 w-4 mr-1" />Decline</Button>
                  </>))}
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Calendar className="h-5 w-5" />Upcoming</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {upcoming.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {role === "advisor" ? "No confirmed sessions yet. Investors and startups can request one from your public profile." : "No upcoming sessions. Open an advisor's profile and choose “Book a session”."}
                  </p>
                ) : upcoming.map((s) => row(s, (
                  <Button size="sm" variant="outline" onClick={() => act(s, "cancel")} disabled={busy !== null}>{spinner(s)}Cancel</Button>
                )))}
              </CardContent>
            </Card>
            {history.length > 0 && (
              <Card>
                <CardHeader><CardTitle>History</CardTitle></CardHeader>
                <CardContent className="space-y-4">{history.map((s) => row(s, null))}</CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
