// Once market evidence is committed, deleting or rewriting it would change
// an advisor's track record. Visibility moderation remains available separately.
export function hasPredictionEvidence(signal) {
  return signal.predictionCheckDate != null || signal.baselinePrice != null || signal.predictionCheckedAt != null;
}

export function predictionConflict() {
  return Object.assign(new Error("This prediction's recorded evidence must be preserved. Publish a new post for changes."), {
    code: "PREDICTION_HISTORY_LOCKED", status: 409,
  });
}

const inputs = ["predictionTicker", "predictionAssetType", "predictionDirection", "predictionTargetPrice", "predictionTimeframe",
  "predictionTimeframeDays", "predictionCheckDate", "baselinePrice", "baselineFetchedAt"];
const outcomes = ["actualPrice", "predictionAccuracy", "predictionResult", "predictionCheckedAt", "predictionExplanation", "predictionPriceEvidence"];

export const PREDICTION_CORRECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

// F-AI-17: the advisor may confirm or correct the AI-extracted terms once,
// within 24 hours of posting, before the deadline and before any check.
// A correction always takes a fresh baseline, so it gives no hindsight edge.
export function predictionCorrectionState(signal, now = Date.now()) {
  if (!signal || signal.postType === "update") return { open: false, reason: "This post has no prediction." };
  if (signal.predictionCheckedAt) return { open: false, reason: "This prediction has already been checked." };
  if (signal.predictionConfirmedAt) return { open: false, reason: "This prediction is already confirmed." };
  if (!signal.predictionDirection || signal.predictionDirection === "neutral") return { open: false, reason: "No prediction was extracted from this post." };
  const created = Date.parse(signal.createdAt);
  if (!Number.isFinite(created) || now - created > PREDICTION_CORRECTION_WINDOW_MS) return { open: false, reason: "The 24-hour window to confirm or correct this prediction has closed." };
  if (signal.predictionCheckDate && Date.parse(signal.predictionCheckDate) <= now) return { open: false, reason: "This prediction's deadline has passed." };
  return { open: true, closesAt: new Date(created + PREDICTION_CORRECTION_WINDOW_MS).toISOString() };
}

export function assertPredictionUpdate(signal, data, { correction = false } = {}) {
  const inputsLocked = hasPredictionEvidence(signal) && !(correction && predictionCorrectionState(signal).open);
  const locked = [...(inputsLocked ? inputs : []), ...(signal.predictionCheckedAt ? outcomes : [])];
  if (locked.some(key => data[key] !== undefined && JSON.stringify(data[key]) !== JSON.stringify(signal[key]))) throw predictionConflict();
}
