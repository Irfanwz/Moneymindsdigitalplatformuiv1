import Anthropic from "@anthropic-ai/sdk";
import { config, getGroqApiKeys } from "../config.js";
import { trackAIRequest, recordSkippedAIRequest } from "./aiUsage.js";
import { requestGroqCompletion } from "./groqKeyPool.js";
import { createRateLimitRetry } from "./aiRateLimitRetry.js";
import { getAiConfig } from "./aiConfigStore.js";
import { requestGemini } from "./geminiProvider.js";

export function configuredProviders(settings = config) {
  const available = {groq:getGroqApiKeys(settings).length>0,gemini:!!settings.geminiApiKey,anthropic:!!settings.anthropicApiKey};
  // Platform policy: legacy single-provider settings must not bypass Groq.
  // All consumers, including document OCR, share this ordered fallback chain.
  return ["groq","gemini","anthropic"].filter(provider=>available[provider]);
}
/** Fixed, credential-free text for why Groq was passed over without a request. */
export function groqSkipReason(error) {
  if(error?.status===401) return "Skipped: every Groq key was rejected (401) recently. Keys are tried again within 10 minutes.";
  if(error?.code==="GROQ_QUOTA_WAIT") return "Skipped: Groq quota needs a longer wait than this run allows.";
  if(error?.status===429) return "Skipped: every Groq key is cooling down after a rate limit.";
  return "Skipped: Groq could not be used for this request.";
}
export async function generateJSON(system,prompt,{maxTokens=1800,maxCompletionTokens,validate,onRetry,rateLimitRetry,purpose="Generate a structured AI assessment",usageDetails={}}={}) {
  if(maxCompletionTokens!==undefined && (!Number.isSafeInteger(maxCompletionTokens) || maxCompletionTokens<=0)) {
    throw new TypeError("maxCompletionTokens must be a positive safe integer.");
  }
  const groqCompletionTokens=maxCompletionTokens ?? maxTokens+2500;
  // Long reviews opt into one shared wait budget across provider fallbacks.
  // Other consumers retain one bounded retry per provider.
  const sharedRetry = createRateLimitRetry({ ...rateLimitRetry, onRetry });
  const settings=await getAiConfig();
  const providers=configuredProviders(settings);
  if(!providers.length) throw new Error("No AI provider is configured. An administrator must configure Groq, Gemini or Anthropic.");
  let lastError;
  let trigger="initial";
  for(const provider of providers) {
    const retry = rateLimitRetry ? sharedRetry : createRateLimitRetry({ onRetry });
    for(;;) {
    try {
      let text;
      if(provider==="groq") {
        const response=await requestGroqCompletion({model:settings.groqModel,messages:[{role:"system",content:system},{role:"user",content:prompt}],response_format:{type:"json_object"},temperature:0.1,max_completion_tokens:groqCompletionTokens,...(settings.groqModel.startsWith("openai/gpt-oss") ? {reasoning_effort:"low"} : {})},{purpose,trigger,details:usageDetails,keys:getGroqApiKeys(settings)});
        text=response.choices[0]?.message?.content;
      } else if(provider==="gemini") {
        text=await requestGemini(settings,{system,parts:[{text:prompt}],maxTokens,json:true},{purpose,trigger,details:usageDetails});
      } else {
        const client=new Anthropic({apiKey:settings.anthropicApiKey,timeout:45000,maxRetries:0});
        const response=await trackAIRequest({provider,model:settings.anthropicModel,purpose,trigger,details:usageDetails},()=>client.messages.create({model:settings.anthropicModel,max_tokens:maxTokens,system,messages:[{role:"user",content:prompt}]}));
        text=response.content.filter(b=>b.type==="text").map(b=>b.text).join("");
      }
      const data=JSON.parse((text || "").replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"").trim());
      if(!data || typeof data!=="object" || Array.isArray(data)) throw new Error("The AI provider returned an invalid report. Please retry.");
      return {data:validate ? validate(data) : data,provider};
    } catch(error) {
      if(typeof error?.code === "string" && error.code.startsWith("AI_")) throw error;
      lastError=error;
      if(await retry(error)) {
        if(error?.code!=="GROQ_QUOTA_WAIT") trigger="retry";
        continue;
      }
      if(provider==="groq" && error?.groqNotSent) {
        // Without this entry the run log shows only the fallback provider.
        await recordSkippedAIRequest({provider,model:settings.groqModel,purpose,trigger,reason:groqSkipReason(error)});
      }
      break;
    }
    }
    trigger="fallback";
  }
  // Native fetch timeouts are DOMExceptions with a numeric code, not HTTP errors.
  // Preserve them so the run reports a timeout instead of an invalid response.
  if(lastError?.status || lastError?.name === "TimeoutError") throw lastError;
  // Usually passes on a later try, so agent runs retry it (retryable).
  throw Object.assign(new Error("The AI provider returned an invalid or incomplete response. Please retry."),{retryable:true});
}
