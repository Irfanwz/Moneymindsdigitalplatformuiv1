import { resolveSignalHorizon } from "../../shared/signalHorizon.js";
import { getAiConfig } from "./aiConfigStore.js";
import { requestGemini } from "./geminiProvider.js";
import Anthropic from "@anthropic-ai/sdk";
import { getGroqApiKeys, config } from "../config.js";
import { parseSignalPrediction } from "./predictionParserService.js";
import { getStockPrice, getCryptoPrice, getHistoricalPrice } from "./marketPriceFetcher.js";
import { isKnownCrypto } from "./cryptoSymbols.js";
import { hasPredictionEvidence, predictionCorrectionState } from "../store/predictionIntegrity.js";
import { trackAIRequest } from "./aiUsage.js";
import { requestGroqCompletion } from "./groqKeyPool.js";

// ─── Accuracy Calculation ─────────────────────────────────────────────────────

/**
 * Score a prediction against the actual price.
 *
 * Scoring:
 *   Direction correct → 50 pts base
 *   Price accuracy (only if direction correct):
 *     0–2% off   → +50 pts  (total 100 — Perfect)
 *     2–5% off   → +35 pts  (total 85  — Good)
 *     5–10% off  → +20 pts  (total 70  — Partial)
 *     10%+ off   → +0 pts   (total 50  — Direction only)
 *   Direction wrong → 0 pts total
 *
 * @param {object} params
 * @param {number} params.baselinePrice
 * @param {number} params.targetPrice
 * @param {number} params.actualPrice
 * @param {'up'|'down'|'neutral'} params.direction
 * @returns {{ score: number, result: string, priceDiffPct: number|null, directionCorrect: boolean }}
 */
export function calculateAccuracy({ baselinePrice, targetPrice, actualPrice, direction }) {
  const actualMoved = actualPrice - baselinePrice;
  const directionCorrect =
    direction === "neutral" ||
    (direction === "up" && actualMoved >= 0) ||
    (direction === "down" && actualMoved <= 0);

  if (!directionCorrect) {
    return { score: 0, result: "incorrect", priceDiffPct: null, directionCorrect: false };
  }

  // Direction only — no price target
  if (targetPrice === null || targetPrice === undefined) {
    return { score: 50, result: "partial", priceDiffPct: null, directionCorrect: true };
  }

  const priceDiffPct = Math.abs((actualPrice - targetPrice) / targetPrice) * 100;
  let pricePoints;
  if (priceDiffPct <= 2) pricePoints = 50;
  else if (priceDiffPct <= 5) pricePoints = 35;
  else if (priceDiffPct <= 10) pricePoints = 20;
  else pricePoints = 0;

  const score = 50 + pricePoints;
  const result = score >= 90 ? "correct" : score >= 70 ? "partial" : score >= 50 ? "partial" : "incorrect";

  return { score, result, priceDiffPct, directionCorrect: true };
}

// ─── AI Explanation ───────────────────────────────────────────────────────────

function buildExplanationPrompt({ signal, actualPrice, score, result, priceDiffPct, directionCorrect }) {
  const ticker = signal.ticker || signal.predictionDirection || "the asset";
  const baseline = signal.baselinePrice;
  const target = signal.predictionTargetPrice;
  const direction = signal.predictionDirection;
  const timeframe = signal.predictionTimeframe || "the period";
  const pricePct = baseline ? (((actualPrice - baseline) / baseline) * 100).toFixed(1) : "N/A";

  return `You are a financial analyst reviewing a prediction accuracy result. Write a 2-sentence plain English explanation.
Be honest, concise, and educational. Do not use markdown. No bullet points.

Prediction details:
- Asset: ${ticker}
- Direction predicted: ${direction} (${directionCorrect ? "CORRECT" : "WRONG"})
- Baseline price: $${baseline}
- Target price: ${target ?? "not specified"}
- Actual price after ${timeframe}: $${actualPrice} (${pricePct > 0 ? "+" : ""}${pricePct}%)
- Accuracy score: ${score}/100 (${result})
${priceDiffPct !== null ? `- Price difference from target: ${priceDiffPct.toFixed(1)}%` : ""}

Write the explanation now (2 sentences max):`;
}

async function generateExplanation(params) {
  const config = await getAiConfig();
  const prompt = buildExplanationPrompt(params);
  let trigger = "initial";

  if (getGroqApiKeys(config).length) {
    try {
      const res = await requestGroqCompletion({
        model: config.groqModel,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.3,
        max_tokens: 1500,
      }, {keys:getGroqApiKeys(config),timeout:30000,purpose:"Explain a prediction result using checked market prices",trigger});
      const text = res.choices[0]?.message?.content?.trim();
      if (text && text.length > 0) return text;
    } catch (err) {
      if(typeof err?.code === "string" && err.code.startsWith("AI_")) throw err;
      console.warn("[PredictionChecker] Groq explanation failed:", err.message);
    }
    trigger = "fallback";
  }

  if (config.geminiApiKey) {
    try {
      return await requestGemini(config,{parts:[{text:prompt}],maxTokens:1500},{purpose:"Explain a prediction result using checked market prices",trigger});
    } catch (error) {
      if (typeof error?.code === "string" && error.code.startsWith("AI_")) throw error;
      console.warn("[PredictionChecker] Gemini explanation failed.");
    }
    trigger = "fallback";
  }

  if (config.anthropicApiKey) {
    try {
      const anthropicClient = new Anthropic({apiKey:config.anthropicApiKey,timeout:30000,maxRetries:0});
      const res = await trackAIRequest({provider:"anthropic",model:config.anthropicModel,purpose:"Explain a prediction result using checked market prices",trigger},()=>anthropicClient.messages.create({
        model: config.anthropicModel,
        max_tokens: 1500,
        messages: [{ role: "user", content: prompt }],
      }));
      const text = res.content[0]?.text?.trim();
      if (text && text.length > 0) return text;
    } catch (err) {
      if(typeof err?.code === "string" && err.code.startsWith("AI_")) throw err;
      console.warn("[PredictionChecker] Claude explanation failed:", err.message);
    }
  }

  // Fallback: rule-based explanation
  const { score, result, directionCorrect } = params;
  if (!directionCorrect) return `The predicted direction was incorrect — the asset moved the opposite way. Score: ${score}/100.`;
  if (score >= 90) return `Outstanding prediction — direction and price target were both highly accurate. Score: ${score}/100.`;
  if (score >= 70) return `Good call overall — direction was correct and price was reasonably close to target. Score: ${score}/100.`;
  return `Direction was correct but price target was missed by a significant margin. Score: ${score}/100.`;
}

// ─── Market Price Fetch ───────────────────────────────────────────────────────

/**
 * Fetch the current price for a ticker.
 * Tries stock first, then crypto. Falls back to null.
 */
async function fetchCurrentPrice(ticker, fresh = false) {
  if (!ticker) return null;
  try {
    // The asset type comes from the symbol, never from whichever lookup answers (LIVE-09).
    if (isKnownCrypto(ticker)) {
      const cryptoPrice = await getCryptoPrice(ticker, { fresh });
      return cryptoPrice === null ? null : {price:cryptoPrice, assetType:"crypto"};
    }
    const stockPrice = await getStockPrice(ticker);
    return stockPrice === null ? null : {price:stockPrice, assetType:"stock"};
  } catch (err) {
    console.warn(`[PredictionChecker] Price fetch failed for ${ticker}:`, err.message);
    return null;
  }
}

// ─── Schedule Prediction ─────────────────────────────────────────────────────

/**
 * Parse a newly created signal and save prediction fields to store.
 * Called fire-and-forget after signal creation.
 *
 * @param {string} signalId
 * @param {object} signal
 * @param {object} store
 */
export async function scheduleSignalPrediction(signalId, signal, store, {strict=false}={}) {
  try {
    const current = await store.findSignalById(signalId);
    if (!current) throw new Error("The signal is no longer available.");
    if(hasPredictionEvidence(current)) return {summary:"This prediction already has recorded market evidence. Its original terms and result are preserved.",eligible:false};
    if (current.updatedAt !== signal.updatedAt) throw new Error("The signal changed before extraction. Retry with its current content.");
    const parsed=await parseSignalPrediction(signal,{strict});
    if(!parsed.ticker || parsed.direction==="neutral") {
      const saved = await store.updateSignalPrediction(signalId,{predictionDirection:"neutral",predictionTicker:parsed.ticker || null,predictionCheckDate:null},{expectedUpdatedAt:signal.updatedAt});
      if (!saved) throw new Error("The signal changed during extraction. Retry with its current content.");
      return {summary:"No directional, identifiable asset prediction was found in this post.",eligible:false};
    }
    const created=Date.parse(signal.createdAt || new Date().toISOString());
    const explicit = resolveSignalHorizon(signal.timeHorizon, created);
    const durationMs = explicit?.milliseconds ?? parsed.timeframeDays * 86400000;
    const deadline = explicit?.checkDate ?? new Date(created + durationMs).toISOString();
    const historical=(Date.now()-created>60*60*1000 || Date.now() >= Date.parse(deadline)) && !signal.baselinePrice;
    const baseline = historical ? null : await fetchCurrentPrice(parsed.ticker, durationMs < 86400000);
    // Daily-close stock data cannot establish a post-baseline observation for
    // a one-day horizon. Do not lock such posts into an impossible pending run.
    const unsupportedHorizon = baseline?.assetType === "stock" && durationMs <= 86400000;
    const baselinePrice = unsupportedHorizon || Date.now() >= Date.parse(deadline) ? null : baseline?.price ?? null;
    const now=new Date().toISOString();
    const checkDate=deadline;
    const updated=await store.updateSignalPrediction(signalId,{
      predictionTicker:parsed.ticker,predictionDirection:parsed.direction,predictionTargetPrice:parsed.targetPrice,
      // Keep the legacy integer day bucket; the timestamp above is the exact deadline.
      predictionTimeframe:explicit?.label ?? parsed.timeframe,predictionTimeframeDays:Math.ceil(durationMs / 86400000),
      predictionCheckDate:baselinePrice ? checkDate : null,baselinePrice,
      predictionAssetType:baselinePrice ? baseline.assetType : null,
      baselineFetchedAt:signal.baselineFetchedAt || (baselinePrice ? now : null),
    }, {expectedUpdatedAt:signal.updatedAt});
    if(!updated) throw new Error("The extracted prediction could not be saved.");
    if (unsupportedHorizon) return {summary:"Prediction extracted but not eligible for scoring: hourly and one-day stock predictions require intraday historical data; the configured checker uses completed daily closes. This post remains editable.",ticker:parsed.ticker,eligible:false,checkDate:null};
    return {summary:historical ? "Prediction extracted. Original baseline is unavailable for this historical signal; no accuracy score will be fabricated." : baselinePrice ? `Prediction saved; evaluation is due ${checkDate}.` : !isKnownCrypto(parsed.ticker) && !(config.alphaVantageKey || config.finnhubApiKey) ? `Prediction extracted for ${parsed.ticker}, but no stock price feed is connected, so no starting price was recorded and it will not be scored.` : "Prediction extracted, but a market price was unavailable. Check the price provider and retry while the signal is fresh.",ticker:parsed.ticker,eligible:!!baselinePrice,checkDate:baselinePrice ? checkDate : null};
  } catch(error) {
    if(strict) throw error;
    console.error("[PredictionChecker] Could not schedule:",error.message);
    return null;
  }
}

/**
 * F-AI-17: the advisor confirms the extracted terms, or corrects them once.
 * A correction re-fetches the baseline at the moment of correction, so the
 * advisor cannot benefit from price moves since posting. The deadline stays.
 */
export async function confirmSignalPrediction(signal, store, changes = {}) {
  const state = predictionCorrectionState(signal);
  if (!state.open) throw Object.assign(new Error(state.reason), { status: 409 });
  const now = new Date().toISOString();
  const ticker = changes.ticker === undefined ? signal.predictionTicker : String(changes.ticker || "").trim().toUpperCase();
  const direction = changes.direction === undefined ? signal.predictionDirection : changes.direction;
  const targetPrice = changes.targetPrice === undefined ? signal.predictionTargetPrice : changes.targetPrice;
  if (!/^[A-Z0-9.\-]{1,12}$/.test(ticker || "")) throw Object.assign(new Error("Enter a valid ticker symbol."), { status: 400 });
  if (!["up", "down"].includes(direction)) throw Object.assign(new Error("Direction must be up or down."), { status: 400 });
  if (targetPrice !== null && !(Number.isFinite(targetPrice) && targetPrice > 0)) throw Object.assign(new Error("Target price must be a positive number."), { status: 400 });
  const corrected = ticker !== signal.predictionTicker || direction !== signal.predictionDirection || targetPrice !== signal.predictionTargetPrice;
  if (!corrected) {
    const saved = await store.updateSignalPrediction(signal.id, { predictionConfirmedAt: now }, { expectedUpdatedAt: signal.updatedAt, uncheckedOnly: true });
    if (!saved) throw Object.assign(new Error("The signal changed. Reload and try again."), { status: 409 });
    return { signal: saved, corrected: false };
  }
  const deadline = signal.predictionCheckDate
    || new Date(Date.parse(signal.createdAt) + (signal.predictionTimeframeDays || 1) * 86400000).toISOString();
  const durationMs = Date.parse(deadline) - Date.now();
  if (durationMs <= 0) throw Object.assign(new Error("This prediction's deadline has passed."), { status: 409 });
  const baseline = await fetchCurrentPrice(ticker, durationMs < 86400000);
  if (!baseline?.price) throw Object.assign(new Error(`No current market price was found for ${ticker}. Check the ticker and try again.`), { status: 422 });
  if (baseline.assetType === "stock" && Date.parse(deadline) - Date.parse(signal.createdAt) <= 86400000) {
    throw Object.assign(new Error("One-day stock predictions cannot be scored with daily closing prices."), { status: 422 });
  }
  const saved = await store.updateSignalPrediction(signal.id, {
    predictionTicker: ticker, predictionDirection: direction, predictionTargetPrice: targetPrice,
    predictionAssetType: baseline.assetType, baselinePrice: baseline.price, baselineFetchedAt: now,
    predictionCheckDate: deadline, predictionConfirmedAt: now, predictionCorrectedAt: now,
  }, { expectedUpdatedAt: signal.updatedAt, uncheckedOnly: true, correction: true });
  if (!saved) throw Object.assign(new Error("The signal changed. Reload and try again."), { status: 409 });
  return { signal: saved, corrected: true };
}

export async function checkOnePrediction(signal, store) {
  try {
    if (signal.predictionCheckedAt) return null;
    if(!signal.baselinePrice || signal.baselinePrice<=0 || !signal.predictionCheckDate || Date.parse(signal.predictionCheckDate)>Date.now()) return null;
    if(!["up","down"].includes(signal.predictionDirection)) return null;
    const effectiveTicker=signal.predictionTicker;
    if(!effectiveTicker) return null;

    const evidence = await getHistoricalPrice(effectiveTicker, signal.predictionCheckDate, {after:signal.baselineFetchedAt || signal.createdAt, assetType:signal.predictionAssetType, maxAgeMs: Date.parse(signal.predictionCheckDate) - Date.parse(signal.createdAt) < 86400000 ? 5 * 60000 : undefined});
    const actualPrice = evidence?.price ?? null;
    if (actualPrice === null) {
      console.warn(`[PredictionChecker] No price found for signal ${signal.id} (ticker: ${effectiveTicker}) — skipping`);
      return null;
    }

    const { score, result, priceDiffPct, directionCorrect } = calculateAccuracy({
      baselinePrice: signal.baselinePrice,
      targetPrice: signal.predictionTargetPrice,
      actualPrice,
      direction: signal.predictionDirection,
    });

    const explanation = await generateExplanation({
      signal: { ...signal, ticker: effectiveTicker },
      actualPrice,
      score,
      result,
      priceDiffPct,
      directionCorrect,
    });

    const updated = await store.updateSignalPrediction(signal.id, {
      actualPrice,
      predictionAccuracy: score,
      predictionResult: result,
      predictionCheckedAt: new Date().toISOString(),
      predictionExplanation: `${explanation} Price basis: ${evidence.description}.`,
      predictionPriceEvidence: evidence,
    }, {uncheckedOnly:true});

    console.log(`[PredictionChecker] Checked signal ${signal.id}: ${score}/100 (${result})`);
    return updated;
  } catch (err) {
    if (typeof err?.code === "string" && err.code.startsWith("AI_")) throw err;
    console.error(`[PredictionChecker] checkOnePrediction failed for ${signal.id}:`, err.message);
    return null;
  }
}

// ─── Check All Due Predictions ─────────────────────────────────────────────────

/**
 * Find all signals past their check date and verify them.
 * Called by the minute-based due-prediction scheduler.
 *
 * @param {object} store
 * @returns {Promise<number>} number of signals checked
 */
export async function checkDuePredictions(store) {
  let checked = 0;
  try {
    const due = await store.listSignalsDueForCheck();
    console.log(`[PredictionChecker] Found ${due.length} signal(s) due for checking`);

    for (const signal of due) {
      const result = await checkOnePrediction(signal, store);
      if (result) checked++;
    }
  } catch (err) {
    console.error("[PredictionChecker] checkDuePredictions error:", err.message);
  }
  return checked;
}
