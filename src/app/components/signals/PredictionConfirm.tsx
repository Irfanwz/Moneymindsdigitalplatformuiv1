import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { confirmSignalPrediction } from "@/app/lib/api";
import type { AdvisorSignal } from "@/app/types/advisor-groups";

const WINDOW_MS = 24 * 60 * 60 * 1000;

// Mirrors predictionCorrectionState on the server (F-AI-17).
export function predictionCorrectionOpen(signal: AdvisorSignal, now = Date.now()) {
  if (signal.predictionCheckedAt || signal.predictionConfirmedAt) return false;
  if (signal.predictionDirection !== "up" && signal.predictionDirection !== "down") return false;
  const created = Date.parse(signal.createdAt);
  if (!Number.isFinite(created) || now - created > WINDOW_MS) return false;
  if (signal.predictionCheckDate && Date.parse(signal.predictionCheckDate) <= now) return false;
  return true;
}

/**
 * Lets the advisor confirm or correct the prediction the AI extracted from
 * their post. A correction records a new starting price at that moment.
 */
export function PredictionConfirm({ signal, token, onUpdated }: { signal: AdvisorSignal; token: string; onUpdated: (signal: AdvisorSignal) => void }) {
  const [editing, setEditing] = useState(false);
  const [ticker, setTicker] = useState(signal.predictionTicker || "");
  const [direction, setDirection] = useState<"up" | "down">(signal.predictionDirection === "down" ? "down" : "up");
  const [target, setTarget] = useState(signal.predictionTargetPrice != null ? String(signal.predictionTargetPrice) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!predictionCorrectionOpen(signal)) {
    if (signal.predictionCorrectedAt) return <p className="mt-1 text-xs text-muted-foreground" data-testid="prediction-corrected">Prediction corrected by the advisor; starting price recorded {new Date(signal.predictionCorrectedAt).toLocaleString()}.</p>;
    if (signal.predictionConfirmedAt) return <p className="mt-1 text-xs text-muted-foreground" data-testid="prediction-confirmed">Prediction confirmed by the advisor.</p>;
    return null;
  }

  const submit = async (changes: { ticker?: string; direction?: "up" | "down"; targetPrice?: number | null }) => {
    setBusy(true); setError("");
    try {
      const result = await confirmSignalPrediction(token, signal.id, changes);
      onUpdated(result.signal);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally { setBusy(false); }
  };

  const closes = new Date(Date.parse(signal.createdAt) + WINDOW_MS).toLocaleString();
  const summary = `${signal.predictionTicker || "?"} ${signal.predictionDirection === "up" ? "up" : "down"}${signal.predictionTargetPrice != null ? ` to $${signal.predictionTargetPrice}` : ""}${signal.predictionTimeframe ? ` within ${signal.predictionTimeframe}` : ""}`;

  return (
    <div className="mt-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm dark:border-blue-900 dark:bg-blue-950/40" data-testid="prediction-confirm">
      <p className="font-medium">Is this the prediction you meant?</p>
      <p className="text-muted-foreground">The AI read your post as: <strong className="text-foreground">{summary}</strong>. Confirm it or correct it by {closes}. After that the terms are final.</p>
      {editing ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-4">
          <Input aria-label="Ticker" value={ticker} onChange={e => setTicker(e.target.value.toUpperCase())} placeholder="Ticker" />
          <select aria-label="Direction" className="h-9 rounded-md border bg-background px-2" value={direction} onChange={e => setDirection(e.target.value as "up" | "down")}>
            <option value="up">Up</option>
            <option value="down">Down</option>
          </select>
          <Input aria-label="Target price" type="number" min="0" step="any" value={target} onChange={e => setTarget(e.target.value)} placeholder="Target price (optional)" />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => submit({ ticker, direction, targetPrice: target.trim() === "" ? null : Number(target) })}>Save</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-4">Saving a correction records a new starting price now. The deadline stays the same.</p>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => submit({})}>Confirm</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>Correct</Button>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
