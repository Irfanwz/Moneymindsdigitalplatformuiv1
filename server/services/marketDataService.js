/**
 * MarketDataService — CoinGecko + Alpha Vantage + Finnhub
 * Uses in-memory cache to avoid hammering external APIs.
 * When a provider is down or a key is missing the result is { data: empty, source: "unavailable" }.
 * Sample/mock data is never returned, so a missing quote can never look like a real price.
 */

import NodeCache from "node-cache";
import { config } from "../config.js";

// Cache TTLs (seconds)
const CRYPTO_TTL = 300;   // 5 minutes
const STOCKS_TTL = 900;   // 15 minutes
const NEWS_TTL   = 600;   // 10 minutes

const cache = new NodeCache({ stdTTL: 600, checkperiod: 120 });

async function safeFetch(url, label) {
  try {
    const res = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "MoneyMinds/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`[MarketData] ${label} fetch failed:`, err.message);
    return null;
  }
}

/* ─────────────────────────────────────────
   CRYPTO — CoinGecko (free, no key needed)
───────────────────────────────────────── */

async function getCryptoPrices(limit = 20) {
  const cacheKey = `crypto_top_${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return { data: cached, source: "cache" };

  const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${limit}&page=1&sparkline=false&price_change_percentage=24h`;
  const raw = await safeFetch(url, "CoinGecko top coins");

  if (!raw) {
    return { data: [], source: "unavailable" };
  }

  const data = raw.map((c) => ({
    id: c.id,
    symbol: c.symbol?.toUpperCase(),
    name: c.name,
    price: c.current_price,
    change24h: c.price_change_percentage_24h,
    marketCap: c.market_cap,
    volume24h: c.total_volume,
    image: c.image,
  }));

  cache.set(cacheKey, data, CRYPTO_TTL);
  return { data, source: "live" };
}

async function getCoinDetail(coinId) {
  const cacheKey = `crypto_detail_${coinId}`;
  const cached = cache.get(cacheKey);
  if (cached) return { data: cached, source: "cache" };

  const url = `https://api.coingecko.com/api/v3/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false`;
  const raw = await safeFetch(url, `CoinGecko detail ${coinId}`);

  if (!raw) return { data: null, source: "unavailable" };

  const data = {
    id: raw.id,
    symbol: raw.symbol?.toUpperCase(),
    name: raw.name,
    price: raw.market_data?.current_price?.usd,
    change24h: raw.market_data?.price_change_percentage_24h,
    change7d: raw.market_data?.price_change_percentage_7d,
    marketCap: raw.market_data?.market_cap?.usd,
    volume24h: raw.market_data?.total_volume?.usd,
    description: raw.description?.en?.slice(0, 500),
    homepage: raw.links?.homepage?.[0],
  };

  cache.set(cacheKey, data, CRYPTO_TTL);
  return { data, source: "live" };
}

/* ─────────────────────────────────────────
   STOCKS — Alpha Vantage
───────────────────────────────────────── */

async function getStockData(symbol) {
  const upper = symbol.toUpperCase();
  const cacheKey = `stock_${upper}`;
  const cached = cache.get(cacheKey);
  if (cached) return { data: cached, source: "cache" };

  if (!config.alphaVantageKey) {
    return { data: null, source: "unavailable" };
  }

  const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${upper}&apikey=${config.alphaVantageKey}`;
  const raw = await safeFetch(url, `Alpha Vantage ${upper}`);
  const q = raw?.["Global Quote"];

  if (!q || !q["05. price"]) {
    return { data: null, source: "unavailable" };
  }

  const data = {
    symbol: upper,
    price: parseFloat(q["05. price"]),
    change: parseFloat(q["09. change"]),
    changePercent: parseFloat(q["10. change percent"]),
    volume: parseInt(q["06. volume"]),
    previousClose: parseFloat(q["08. previous close"]),
  };

  cache.set(cacheKey, data, STOCKS_TTL);
  return { data, source: "live" };
}

/* ─────────────────────────────────────────
   FINANCIAL NEWS — Finnhub
───────────────────────────────────────── */

async function getFinancialNews(category = "general", limit = 20) {
  const cacheKey = `news_${category}_${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return { data: cached, source: "cache" };

  if (!config.finnhubApiKey) {
    return { data: [], source: "unavailable" };
  }

  const url = `https://finnhub.io/api/v1/news?category=${category}&token=${config.finnhubApiKey}`;
  const raw = await safeFetch(url, `Finnhub news ${category}`);

  if (!raw || !Array.isArray(raw)) {
    return { data: [], source: "unavailable" };
  }

  const data = raw.slice(0, limit).map((n) => ({
    headline: n.headline,
    summary: n.summary,
    source: n.source,
    datetime: n.datetime,
    url: n.url,
    image: n.image,
    category: n.category,
  }));

  cache.set(cacheKey, data, NEWS_TTL);
  return { data, source: "live" };
}

/* ─────────────────────────────────────────
   COMBINED SNAPSHOT — for AI agent context
───────────────────────────────────────── */

async function getMarketSnapshot() {
  const [crypto, news] = await Promise.allSettled([
    getCryptoPrices(10),
    getFinancialNews("general", 5),
  ]);

  return {
    crypto: crypto.status === "fulfilled" && crypto.value.source !== "unavailable" ? crypto.value.data.slice(0, 10) : [],
    news: news.status === "fulfilled" && news.value.source !== "unavailable" ? news.value.data.slice(0, 5) : [],
    timestamp: new Date().toISOString(),
  };
}

export const marketDataService = {
  getCryptoPrices,
  getCoinDetail,
  getStockData,
  getFinancialNews,
  getMarketSnapshot,
};
