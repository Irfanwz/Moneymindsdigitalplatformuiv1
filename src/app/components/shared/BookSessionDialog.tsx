import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Textarea } from "@/app/components/ui/textarea";
import { requestSession } from "@/app/lib/api";

// <input type="datetime-local"> works in local time without a zone: "YYYY-MM-DDTHH:mm".
const localInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

interface Props {
  open: boolean;
  onClose: () => void;
  advisorId: string;
  advisorName: string;
}

/** Ask an advisor for a free advisory session; the advisor accepts or declines it. */
export function BookSessionDialog({ open, onClose, advisorId, advisorName }: Props) {
  const navigate = useNavigate();
  const earliest = new Date(Date.now() + 61 * 60 * 1000);
  const latest = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const [startsAt, setStartsAt] = useState("");
  const [duration, setDuration] = useState<30 | 45 | 60>(30);
  const [topic, setTopic] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!startsAt) return setError("Choose a date and time.");
    if (topic.trim().length < 5) return setError("Describe what you would like to discuss (at least 5 characters).");
    setBusy(true);
    try {
      const result = await requestSession({ advisorId, startsAt: new Date(startsAt).toISOString(), durationMinutes: duration, topic: topic.trim() });
      toast.success(result.message);
      onClose();
      navigate("/sessions");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The request could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !value && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Book a session</DialogTitle>
          <DialogDescription>Request a session with {advisorName}. They will accept or decline, and you will be notified.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="session-start" className="text-sm font-medium">Date and time (your time zone)</label>
            <Input id="session-start" type="datetime-local" value={startsAt} min={localInput(earliest)} max={localInput(latest)} onChange={(e) => setStartsAt(e.target.value)} />
            <p className="text-xs text-muted-foreground">At least one hour from now, and within the next 90 days.</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="session-length" className="text-sm font-medium">Length</label>
            <select id="session-length" className="w-full rounded-lg border bg-background px-3 py-2 text-sm min-h-10" value={duration} onChange={(e) => setDuration(Number(e.target.value) as 30 | 45 | 60)}>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="session-topic" className="text-sm font-medium">What would you like to discuss?</label>
            <Textarea id="session-topic" rows={3} maxLength={500} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="For example: reviewing my seed round terms" />
          </div>
          {error && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Send request
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
