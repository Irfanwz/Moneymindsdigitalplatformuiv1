import { trackAIRequest } from "./aiUsage.js";
import { geminiResponseError } from "./geminiErrors.js";

// Gemini answers 503 "high demand" for brief spikes; a second try a moment later
// usually succeeds. Only 503 is retried: other errors need a settings change,
// and 429 quota waits are handled by the shared rate-limit retry.
export const GEMINI_UNAVAILABLE_RETRY_DELAYS_MS = [1000, 3000];

/** Native Gemini REST API. Credentials stay in headers, never URLs or errors. */
export async function requestGemini(settings, request, usage={}, {retryDelaysMs=GEMINI_UNAVAILABLE_RETRY_DELAYS_MS}={}) {
  for (let attempt = 0; ; attempt++) {
    try {
      // Each attempt is its own usage record, so the run log shows the retry.
      return await requestGeminiOnce(settings, request, attempt ? {...usage, trigger:"retry"} : usage);
    } catch (error) {
      const delay = retryDelaysMs[attempt];
      if (error?.status !== 503 || delay === undefined) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

async function requestGeminiOnce(settings, {system,parts,maxTokens=1800,json=false}, usage) {
  // Google model listings return resource names such as models/gemini-... .
  // Accept those as well as the bare model IDs shown in Admin > AI Config.
  const model = settings.geminiModel.trim().replace(/^models\//, "");
  const response = await trackAIRequest({provider:"gemini",model,...usage},async()=>{
    const result = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{
      method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":settings.geminiApiKey},
      signal:AbortSignal.timeout(45000),
      body:JSON.stringify({...(system ? {systemInstruction:{parts:[{text:system}]}} : {}),
        contents:[{role:"user",parts}],generationConfig:{maxOutputTokens:maxTokens+2500,...(json ? {responseMimeType:"application/json"} : {})}}),
    });
    if (!result.ok) throw await geminiResponseError(result);
    const data = await result.json();
    return {...data,usage:data.usageMetadata,model:data.modelVersion || model};
  });
  const candidate = response.candidates?.[0];
  if (candidate?.finishReason !== "STOP") throw new Error("Gemini returned a blocked or incomplete response. Please retry or check the model settings.");
  const text = (candidate.content?.parts || []).filter(part=>!part.thought && typeof part.text==="string").map(part=>part.text).join("").trim();
  if (!text) throw new Error("Gemini returned no usable text.");
  return text;
}
