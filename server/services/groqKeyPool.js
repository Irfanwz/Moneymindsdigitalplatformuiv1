import Groq from "groq-sdk";
import { getGroqApiKeys } from "../config.js";
import { trackAIRequest } from "./aiUsage.js";
import { createGroqQuotaState, reserveGroqQuota, finishGroqQuota } from "./groqQuota.js";

// Process-local routing. No credentials are included in results, usage or logs.
let pool = { entries: [], cursor: 0, quota: createGroqQuotaState() };

// A key rejected with 401 is skipped for this long, then tried again. A
// permanent flag kept a long-running server off Groq until it was restarted.
export const REJECTED_KEY_RETRY_MS = 10 * 60 * 1000;
const isRejected = entry => entry.rejectedUntil > Date.now();

/** Mark errors raised before this call sent any request, so callers can log the skip. */
function notSent(error) {
  return Object.assign(error, { groqNotSent: true });
}

export function retryAfterSeconds(error) {
  const value = error?.headers?.get?.("retry-after") ?? error?.headers?.["retry-after"];
  if (value !== undefined && value !== null && String(value).trim()) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.max(1, Math.ceil(seconds));
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(1, Math.ceil((date - Date.now()) / 1000));
  }
  return 30;
}

function currentPool(keys) {
  if (keys.length !== pool.entries.length || keys.some((key, i) => pool.entries[i].key !== key)) {
    pool = { entries: keys.map(key => ({ key, active: 0, rejectedUntil: 0, cooldownUntil: 0 })), cursor: 0, quota: createGroqQuotaState() };
  }
  return pool;
}

function cooldownError(entries) {
  const readyAt = Math.min(...entries.map(entry => entry.cooldownUntil));
  return Object.assign(new Error("Groq is cooling down after a rate limit. Please retry later."), {
    status: 429,
    headers: new Headers({ "retry-after": String(Math.max(1, Math.ceil((readyAt - Date.now()) / 1000))) }),
  });
}

function selectKey(state, attempted) {
  if (!state.entries.length) throw new Error("No Groq API key is configured.");
  const candidates = state.entries.filter(entry => !isRejected(entry) && !attempted.has(entry));
  if (!candidates.length) throw Object.assign(new Error("The configured Groq keys were rejected. They will be tried again within 10 minutes; check the keys if this continues."), { status: 401 });
  const available = candidates.filter(entry => entry.cooldownUntil <= Date.now());
  if (!available.length) throw cooldownError(candidates);
  const leastActive = Math.min(...available.map(entry => entry.active));
  for (let offset = 0; offset < state.entries.length; offset++) {
    const index = (state.cursor + offset) % state.entries.length;
    const entry = state.entries[index];
    if (available.includes(entry) && entry.active === leastActive) {
      state.cursor = (index + 1) % state.entries.length;
      entry.active++;
      return entry;
    }
  }
}

function isTransient(error) {
  return error?.status === 408 || (error?.status >= 500 && error?.status <= 599) ||
    (typeof Groq.APIConnectionError === "function" && error instanceof Groq.APIConnectionError);
}

function timeoutError() {
  return Object.assign(new Error("The Groq request timed out. Please retry."), {
    status: 408, code: "GROQ_REQUEST_TIMEOUT",
  });
}

/** Distribute independent requests across keys; never send a successful prompt to all keys. */
export async function requestGroqCompletion(payload, {
  timeout = 45000,
  purpose = "Generate an AI assessment",
  trigger = "initial",
  details = {},
  keys = getGroqApiKeys(),
} = {}) {
  const state = currentPool(keys);
  const attempted = new Set();
  const deadline = Date.now() + timeout;
  for (;;) {
    // Selection/reservation happens synchronously before the first await.
    const previousCursor = state.cursor;
    let entry;
    try {
      entry = selectKey(state, attempted);
    } catch (error) {
      throw attempted.size ? error : notSent(error);
    }
    let reservation;
    try {
      // A new logical request respects learned quota before usage is recorded.
      // Continue to try other ready keys within an existing failover sequence.
      reservation = reserveGroqQuota(state.quota, payload, { bypassWait: attempted.size > 0 });
    } catch (error) {
      state.cursor = previousCursor;
      entry.active--;
      throw attempted.size ? error : notSent(error);
    }
    attempted.add(entry);
    let responseHeaders;
    let sent = false;
    try {
      return await trackAIRequest({ provider: "groq", model: payload.model, purpose, trigger, details },
        async () => {
          // Budget checks and usage persistence happen before this callback.
          const remaining = deadline - Date.now();
          if (remaining <= 0) throw timeoutError();
          const slots = 1 + state.entries.filter(candidate => !isRejected(candidate) && !attempted.has(candidate) && candidate.cooldownUntil <= Date.now()).length;
          const attemptTimeout = Math.max(1, Math.floor(remaining / slots));
          const client = new Groq({ apiKey: entry.key, timeout: attemptTimeout, maxRetries: 0 });
          const controller = new AbortController();
          // Keep the deadline active through response-body parsing, not just headers.
          const timer = setTimeout(() => controller.abort(), attemptTimeout);
          try {
            sent = true;
            const pending = client.chat.completions.create(payload, { signal: controller.signal });
            if (typeof pending.withResponse === "function") {
              const { data, response } = await pending.withResponse();
              responseHeaders = response.headers;
              return data;
            }
            return await pending;
          } catch (error) {
            if (controller.signal.aborted) throw timeoutError();
            throw error;
          } finally {
            clearTimeout(timer);
          }
        });
    } catch (error) {
      responseHeaders ||= error?.headers;
      if (typeof error?.code === "string" && error.code.startsWith("AI_")) throw error;
      if (error?.status === 401) {
        entry.rejectedUntil = Date.now() + REJECTED_KEY_RETRY_MS;
      }
      if (error?.status === 429) {
        // Respect this key's retry window while trying other ready saved keys.
        entry.cooldownUntil = Math.max(entry.cooldownUntil, Date.now() + retryAfterSeconds(error) * 1000);
      }
      const hasNextKey = state.entries.some(candidate => !isRejected(candidate) && !attempted.has(candidate) && candidate.cooldownUntil <= Date.now());
      const retryable = [401, 403, 413, 429].includes(error?.status) || isTransient(error);
      if (retryable && hasNextKey && Date.now() < deadline) {
        trigger = "retry";
        continue;
      }
      const usable = state.entries.filter(candidate => !isRejected(candidate));
      if (retryable && usable.length && usable.every(candidate => candidate.cooldownUntil > Date.now())) {
        throw cooldownError(usable);
      }
      // Every eligible saved key has at most one attempt in this sequence.
      // The caller can now fall back to another configured provider or report
      // the last real rejection; rotating keys never guarantees more quota.
      throw error;
    } finally {
      finishGroqQuota(reservation, responseHeaders, { sent });
      entry.active--;
    }
  }
}
