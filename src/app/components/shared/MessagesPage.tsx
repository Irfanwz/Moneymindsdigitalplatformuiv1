import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Check, Loader2, MessageSquare, Send, UserPlus, X } from "lucide-react";
import { DashboardLayout } from "@/app/components/DashboardLayout";
import { Card } from "@/app/components/ui/card";
import { Button } from "@/app/components/ui/button";
import { Badge } from "@/app/components/ui/badge";
import { Textarea } from "@/app/components/ui/textarea";
import { useAuth } from "@/app/contexts/AuthContext";
import {
  getConversation, listConnections, listConversations, sendChatMessage, updateConnection,
  type ChatMessage, type Connection, type Conversation,
} from "@/app/lib/api";

const REFRESH_MS = 10_000;
const time = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Connection requests and direct messages with accepted connections (UAT F-SES-02). */
export function MessagesPage() {
  const { user, session } = useAuth();
  const role = user?.currentRole ?? user?.approvedRoles?.[0] ?? "investor";
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("c");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [requests, setRequests] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [thread, setThread] = useState<{ name: string; messages: ChatMessage[] } | null>(null);
  const [threadError, setThreadError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const loadLists = useCallback(async () => {
    try {
      const [c, r] = await Promise.all([listConversations(), listConnections(session?.token ?? "")]);
      setConversations(c.conversations);
      setRequests(r.connections.filter((x) => x.status === "pending"));
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load your messages.");
    } finally {
      setLoading(false);
    }
  }, [session?.token]);

  const loadThread = useCallback(async (id: string) => {
    try {
      const t = await getConversation(id);
      setThread({ name: t.otherUserName, messages: t.messages });
      setThreadError("");
    } catch (error) {
      setThread(null);
      setThreadError(error instanceof Error ? error.message : "Could not open this conversation.");
    }
  }, []);

  useEffect(() => { void loadLists(); }, [loadLists]);
  useEffect(() => {
    setThread(null);
    setThreadError("");
    if (selectedId) void loadThread(selectedId);
  }, [selectedId, loadThread]);
  // New messages arrive by polling while the page is open.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      void loadLists();
      if (selectedId) void loadThread(selectedId);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [selectedId, loadLists, loadThread]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [thread?.messages.length]);

  async function answer(connection: Connection, status: "accepted" | "rejected") {
    setAnswering(connection.id);
    try {
      await updateConnection(session?.token ?? "", connection.id, status);
      toast.success(status === "accepted" ? `You are now connected with ${connection.otherUserName}.` : "Request declined.");
      await loadLists();
      if (status === "accepted") setParams({ c: connection.id });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not answer the request.");
    } finally {
      setAnswering(null);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!selectedId || !body) return;
    setSending(true);
    try {
      const { message } = await sendChatMessage(selectedId, body);
      setThread((t) => (t ? { ...t, messages: [...t.messages, message] } : t));
      setDraft("");
      void loadLists();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Your message was not sent.");
    } finally {
      setSending(false);
    }
  }

  const received = requests.filter((r) => r.direction === "received");
  const sent = requests.filter((r) => r.direction === "sent");
  const findPeople = role === "advisor" ? null : `/${role}/find-advisors`;

  return (
    <DashboardLayout userRole={role} userName={user?.fullName ?? ""}>
      <div className="w-full space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Messages</h1>
          <p className="text-muted-foreground mt-1">Message people you are connected with. Connection requests appear here too.</p>
        </div>

        {loadError && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{loadError}</p>}

        {received.length > 0 && (
          <Card className="p-4 space-y-3">
            <h2 className="font-semibold flex items-center gap-2"><UserPlus className="h-4 w-4" /> Connection requests</h2>
            {received.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 first:border-t-0 first:pt-0">
                <div>
                  <p className="font-medium">{r.otherUserName}</p>
                  {r.message && <p className="text-sm text-muted-foreground">“{r.message}”</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => answer(r, "accepted")} disabled={answering !== null}>
                    {answering === r.id ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}Accept
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => answer(r, "rejected")} disabled={answering !== null}>
                    <X className="h-4 w-4 mr-1" />Decline
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}

        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Card className="p-0 overflow-hidden">
            <div className="px-4 py-3 border-b font-semibold">Conversations</div>
            {loading ? (
              <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : conversations.length === 0 ? (
              <div className="p-4 text-sm text-muted-foreground space-y-2">
                <p>No conversations yet. You can message someone once they accept your connection request.</p>
                {findPeople && <Link className="text-emerald-700 dark:text-emerald-400 underline" to={findPeople}>Find advisors to connect with</Link>}
              </div>
            ) : (
              <ul>
                {conversations.map((c) => (
                  <li key={c.connectionId}>
                    <button
                      type="button"
                      onClick={() => setParams({ c: c.connectionId })}
                      className={`w-full text-left px-4 py-3 border-b hover:bg-muted/50 ${selectedId === c.connectionId ? "bg-muted" : ""}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{c.otherUserName}</span>
                        {c.unread > 0 && <Badge className="bg-emerald-600 text-white">{c.unread}</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        {c.lastMessage ? `${c.lastMessage.fromMe ? "You: " : ""}${c.lastMessage.body}` : "No messages yet"}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {sent.length > 0 && (
              <div className="px-4 py-3 text-xs text-muted-foreground border-t">
                Waiting for a reply from: {sent.map((s) => s.otherUserName).join(", ")}
              </div>
            )}
          </Card>

          <Card className="flex flex-col min-h-[420px] p-0 overflow-hidden">
            {!selectedId ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground p-8 text-center">
                <MessageSquare className="h-8 w-8" />
                <p>Choose a conversation to read and reply.</p>
              </div>
            ) : threadError ? (
              <p role="alert" className="m-4 rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{threadError}</p>
            ) : !thread ? (
              <div className="flex flex-1 justify-center items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                <div className="px-4 py-3 border-b font-semibold">{thread.name}</div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[60vh]">
                  {thread.messages.length === 0 && <p className="text-sm text-muted-foreground">Say hello to start the conversation.</p>}
                  {thread.messages.map((m) => (
                    <div key={m.id} className={`flex ${m.fromMe ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${m.fromMe ? "bg-emerald-600 text-white" : "bg-muted"}`}>
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <p className={`mt-1 text-[11px] ${m.fromMe ? "text-emerald-100" : "text-muted-foreground"}`}>{time(m.createdAt)}</p>
                      </div>
                    </div>
                  ))}
                  <div ref={bottom} />
                </div>
                <form onSubmit={send} className="border-t p-3 flex gap-2 items-end">
                  <Textarea
                    aria-label="Message"
                    value={draft}
                    maxLength={2000}
                    rows={2}
                    placeholder="Write a message"
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(e); } }}
                  />
                  <Button type="submit" disabled={sending || !draft.trim()}>
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    <span className="sr-only">Send</span>
                  </Button>
                </form>
              </>
            )}
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
