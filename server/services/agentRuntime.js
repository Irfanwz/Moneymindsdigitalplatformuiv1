import { waitUntil } from "@vercel/functions";
import { createUsageTracker } from "./aiUsage.js";
import { GeminiProviderError } from "./geminiErrors.js";

export class AgentSkipped extends Error {}

// Waits before a run is tried again after a temporary AI failure (UAT LIVE-05). Each new attempt
// starts the provider chain again from Groq, so an overloaded Gemini no longer ends the run.
// AGENT_RETRY_DELAYS_MS (comma-separated milliseconds; empty for none) overrides the default.
export const AGENT_RETRY_DELAYS_MS = [60_000, 180_000];
function retryDelaysFromEnv() {
  if (process.env.VERCEL) return [];
  const raw = process.env.AGENT_RETRY_DELAYS_MS;
  if (raw === undefined) return AGENT_RETRY_DELAYS_MS;
  return raw.split(",").map((v) => v.trim()).filter(Boolean).map(Number).filter((v) => Number.isFinite(v) && v >= 0);
}
const RESTART_STAGE = "Restarted after interruption";

/** True for failures that may pass on their own: overloaded or rate-limited providers, timeouts, bad output. */
export function isTransientAiError(error) {
  if (!error || error instanceof AgentSkipped) return false;
  if (error.name === "TimeoutError" || error.retryable === true) return true;
  return [429, 500, 502, 503, 504, 529].includes(error.status);
}

// Serverless requests cannot wait minutes, so there a failed attempt ends the run as before.
export async function executeTrackedRun(store, run, work, { retryDelays = retryDelaysFromEnv() } = {}) {
  const events=[...(run.events || []),{stage:"Starting",at:new Date().toISOString()}];
  const claimed = await store.updateAgentRun(run.id,{status:"running",startedAt:new Date().toISOString(),stage:"Starting",progress:5,events},"queued");
  if (!claimed) return store.getAgentRun(run.id);
  const usage=createUsageTracker(async snapshot=>{
    // One retry absorbs a transient storage hiccup before the run is failed closed.
    let saved=await store.updateAgentRun(run.id,{usage:snapshot},"running").catch(()=>null);
    if(!saved) {
      await new Promise(r=>setTimeout(r,250));
      saved=await store.updateAgentRun(run.id,{usage:snapshot},"running");
    }
    if(!saved) throw new Error("Run is no longer active.");
  }, {store,agentKey:run.agentKey});
  const progress = (stage,value) => {
    events.push({stage,at:new Date().toISOString()});
    return store.updateAgentRun(run.id,{stage,progress:value,events:[...events]},"running");
  };
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await usage.run(()=>work(progress));
      await usage.settle();
      return await store.updateAgentRun(run.id,{status:"completed",stage:"Complete",progress:100,events:[...events,{stage:"Result saved",at:new Date().toISOString()}],result:result ?? {},usage:usage.snapshot(),completedAt:new Date().toISOString()},"running");
    } catch(error) {
      const settled = await usage.settle().then(()=>true,()=>false);
      if (settled && attempt < retryDelays.length && isTransientAiError(error)) {
        const wait = retryDelays[attempt];
        // Saving the stage also shows the run is alive, so it is not mistaken for an interrupted one.
        const stillRunning = await progress(`${safeAgentError(error)} Trying again in ${Math.round(wait/1000)} seconds (attempt ${attempt+2} of ${retryDelays.length+1}).`,50).catch(()=>null);
        if (stillRunning) {
          await new Promise(r=>setTimeout(r,wait));
          continue;
        }
      }
      const skipped = error instanceof AgentSkipped;
      return store.updateAgentRun(run.id,{status:skipped ? "skipped" : "failed",stage:skipped ? "No eligible work" : "Needs attention",error:safeAgentError(error),events:[...events,{stage:skipped ? "No eligible work" : "Failed",at:new Date().toISOString()}],usage:usage.snapshot(),completedAt:new Date().toISOString()},"running");
    }
  }
}

export function safeAgentError(error) {
  if (error?.code === "AI_TOKEN_LIMIT") return error.message;
  if (error?.name === "TimeoutError") return "The AI provider did not respond before the request timed out. Please retry shortly.";
  // These messages are fixed translations; raw provider bodies are never stored.
  if (error instanceof GeminiProviderError) return error.message;
  // Provider errors can include request headers or URLs. Never send those to users.
  if (error?.status===401 || error?.status===403) return "The AI provider rejected the configured credentials. An administrator needs to check the provider key.";
  if (error?.status===413) return "The AI request is too large for the provider's token or request-size limit. Shorten the source content, or use Auto with another configured provider or model that supports a larger request.";
  if (error?.status===429) return "The AI provider rate limit was reached. Please retry shortly.";
  return String(error?.message || "The agent could not finish. Please retry.").replace(/(?:sk-|gsk_|tvly-)[\w-]+/g,"[redacted]").slice(0,500);
}

export function keepAlive(promise) {
  const observed = promise.catch(error=>console.error("[Agent]",safeAgentError(error)));
  if (process.env.VERCEL) waitUntil(observed);
  return observed;
}

const minutes = (name, fallback) => {
  const value = Number(process.env[name]);
  return (Number.isFinite(value) && value > 0 ? value : fallback) * 60 * 1000;
};
// Time limits (UAT LIVE-05): a run that keeps going far longer than any agent needs is stopped, and a
// queued run that never started is closed so it does not sit in the list for days.
export const agentTimeLimits = () => ({
  staleMs: 10 * 60 * 1000,
  maxRunMs: minutes("AGENT_MAX_RUN_MINUTES", 45),
  maxQueuedMs: minutes("AGENT_MAX_QUEUED_MINUTES", 24 * 60),
});

async function failRun(store, run, expectedStatus, stage, error) {
  if(run.agentKey==="document") await store.updateProfileVerification(run.targetId,{status:"manual_review",aiConfidence:null,aiReasoning:"Processing did not finish. Please upload the document again, or ask an administrator to review it."});
  if(run.agentKey==="verification") await store.updateVerification(run.targetId,{status:"failed",summary:error});
  await store.updateAgentRun(run.id,{status:"failed",stage,error,completedAt:new Date().toISOString()},expectedStatus);
}

// A run with no saved progress for 10 minutes was cut off, usually by a server restart. It is put
// back in the queue once (`restart` starts it again); a second interruption fails it.
export async function expireStaleRuns(store, { restart } = {}) {
  const limits=agentTimeLimits();
  const now=Date.now();
  const runs=await store.listAgentRuns({status:"running",limit:200});
  for(const run of runs) {
    const startedAt=Date.parse(run.startedAt || run.createdAt);
    if(now-startedAt>limits.maxRunMs) {
      await failRun(store,run,"running","Timed out",`This run took longer than ${Math.round(limits.maxRunMs/60000)} minutes and was stopped. Please retry.`);
      continue;
    }
    if(now-Date.parse(run.updatedAt)>limits.staleMs) {
      const restarted=(run.events || []).some(e=>e?.stage===RESTART_STAGE);
      if(restart && run.agentKey!=="document" && !restarted) {
        const requeued=await store.updateAgentRun(run.id,{status:"queued",stage:"Queued",progress:0,error:null,events:[...(run.events || []),{stage:RESTART_STAGE,at:new Date().toISOString()}]},"running");
        if(requeued) restart(requeued);
        continue;
      }
      await failRun(store,run,"running","Interrupted","This run was interrupted before it finished. Please retry.");
    }
  }
  const queued=await store.listAgentRuns({status:"queued",limit:200,oldestFirst:true});
  for(const run of queued) {
    if(now-Date.parse(run.createdAt)>limits.maxQueuedMs) {
      await failRun(store,run,"queued","Not started",`This run waited more than ${Math.round(limits.maxQueuedMs/3600000)} hours without starting. Please retry.`);
    }
  }
}
