import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createApp } from "../server/app.js";
import { getCryptoPrice, getHistoricalPrice } from "../server/services/marketPriceFetcher.js";
import { isKnownCrypto } from "../server/services/cryptoSymbols.js";

afterEach(() => vi.unstubAllGlobals());

describe("LIVE-09: stock tickers are never priced as crypto tokens", () => {
  it("does not look up unknown symbols on CoinGecko", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ aapl: { usd: 0.181455 } }) }));
    vi.stubGlobal("fetch", fetchSpy);
    expect(await getCryptoPrice("AAPL")).toBeNull();
    const deadline = new Date(Date.now() - 60_000).toISOString();
    expect(await getHistoricalPrice("AAPL", deadline, { assetType: "crypto", after: new Date(Date.now() - 86400000).toISOString() })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("still prices known coins", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ bitcoin: { usd: 45000 } }) })));
    expect(await getCryptoPrice("BTC", { fresh: true })).toBe(45000);
    expect(isKnownCrypto("eth")).toBe(true);
    expect(isKnownCrypto("AAPL")).toBe(false);
  });
});

describe("LIVE-10: the Verified label follows the real verification", () => {
  it("reports isVerified per advisor in the public directory", async () => {
    const store = createMemoryStore();
    async function advisor(email, verified) {
      let u = await store.createUserProfile({ fullName: email, email, passwordHash: "x", requestedRoles: ["advisor"] });
      await store.updateApproval(u.id, { status: "approved", approvedRoles: ["advisor"] });
      await store.upsertAdvisorProfile(u.id, { title: "Advisor", expertiseAreas: [], industries: [], certifications: [], isPublic: true, isVerified: verified });
      return u.id;
    }
    const plain = await advisor("plain@example.test", false);
    const verified = await advisor("verified@example.test", true);
    const res = await request(createApp(store, { backgroundJobs: false })).get("/api/public/advisors").expect(200);
    const byUser = Object.fromEntries(res.body.advisors.map((a) => [a.userId, a.isVerified]));
    expect(byUser[plain]).toBe(false);
    expect(byUser[verified]).toBe((await store.findAdvisorProfileByUserId(verified)).isVerified === true);
  });
});
