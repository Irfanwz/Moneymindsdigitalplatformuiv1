import { config } from "../config.js";

// Error monitoring: every unhandled server error (HTTP 5xx) is POSTed as redacted JSON
// to ERROR_ALERT_WEBHOOK_URL (Slack/Teams/PagerDuty/any HTTPS endpoint).
// Only classification data is sent: no request bodies, headers, cookies, keys or user data.

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
let sentAt = [];

export function resetErrorAlertThrottle() { sentAt = []; }

export function buildErrorAlert({ referenceId, error, method, path, status }) {
  return {
    text: `MoneyMinds server error ${referenceId}: ${method} ${path} -> ${status}`,
    referenceId,
    environment: config.nodeEnv,
    status,
    route: `${method} ${path}`,
    errorName: error?.name || "Error",
    errorCode: typeof error?.code === "string" ? error.code : undefined,
    time: new Date().toISOString(),
  };
}

// Never throws and never blocks the response. Returns whether an alert was dispatched.
export async function sendErrorAlert(payload, { url = config.errorAlertWebhookUrl, fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  if (!url || typeof fetchImpl !== "function") return false;
  sentAt = sentAt.filter(time => now - time < WINDOW_MS);
  if (sentAt.length >= MAX_PER_WINDOW) return false; // flood protection during an outage
  sentAt.push(now);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
