import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createApp } from "../server/app.js";
import { createToken } from "../server/auth.js";
import { getCryptoPrice } from "../server/services/marketPriceFetcher.js";

vi.mock("../server/services/aiProvider.js", () => ({ configuredProviders: () => ["test"], generateJSON: vi.fn() }));
vi.mock("../server/services/marketPriceFetcher.js", () => ({ getStockPrice: vi.fn(async () => null), getCryptoPrice: vi.fn(async () => 100), getHistoricalPrice: vi.fn() }));

let store, app, advisor, other, group;
const auth = (user) => ({ Cookie: `mm_token=${createToken(user)}` });
const post = { title: "BTC outlook", content: "Bitcoin will rise next week", tags: [], postType: "signal", signalType: "buy" };
const future = () => new Date(Date.now() + 7 * 86400000).toISOString();

async function extracted(extra = {}) {
  const signal = await store.createSignal(group.id, advisor.id, post);
  return store.updateSignalPrediction(signal.id, {
    predictionTicker: "BTC", predictionDirection: "up", predictionTargetPrice: 110, predictionTimeframe: "1 week", predictionTimeframeDays: 7,
    predictionCheckDate: future(), baselinePrice: 90, baselineFetchedAt: new Date().toISOString(), predictionAssetType: "crypto", ...extra,
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  store = createMemoryStore();
  for (const [name, email] of [["Advisor", "advisor@example.test"], ["Other", "other@example.test"]]) {
    let u = await store.createUserProfile({ fullName: name, email, passwordHash: "unused", requestedRoles: ["advisor"] });
    await store.updateApproval(u.id, { status: "approved", approvedRoles: ["advisor"] });
    u = await store.findUserById(u.id);
    await store.upsertAdvisorProfile(u.id, { title: name, expertiseAreas: [], industries: [], certifications: [] });
    if (name === "Advisor") advisor = u; else other = u;
  }
  group = await store.createGroup(advisor.id, { name: "Signals", description: "Fixture", category: "crypto", isPaid: false, isPrivate: false });
  app = createApp(store, { backgroundJobs: false });
});

describe("Advisor confirms or corrects the extracted prediction (F-AI-17)", () => {
  it("confirms as extracted without touching the baseline, and only once", async () => {
    const signal = await extracted();
    const view = await request(app).get(`/api/signals/${signal.id}/prediction`).set(auth(advisor)).expect(200);
    expect(view.body.correction.open).toBe(true);
    expect(view.body.ticker).toBe("BTC");
    const res = await request(app).post(`/api/signals/${signal.id}/prediction/confirm`).set(auth(advisor)).send({}).expect(200);
    expect(res.body.corrected).toBe(false);
    expect(res.body.signal.predictionConfirmedAt).toBeTruthy();
    expect(res.body.signal.baselinePrice).toBe(90);
    await request(app).post(`/api/signals/${signal.id}/prediction/confirm`).set(auth(advisor)).send({ direction: "down" }).expect(409);
  });

  it("a correction records a fresh baseline now and keeps the deadline", async () => {
    const signal = await extracted();
    getCryptoPrice.mockResolvedValueOnce(105);
    const res = await request(app).post(`/api/signals/${signal.id}/prediction/confirm`).set(auth(advisor)).send({ direction: "down", targetPrice: 95 }).expect(200);
    expect(res.body.corrected).toBe(true);
    expect(res.body.signal).toMatchObject({ predictionDirection: "down", predictionTargetPrice: 95, baselinePrice: 105, predictionCheckDate: signal.predictionCheckDate });
    expect(res.body.signal.predictionCorrectedAt).toBeTruthy();
  });

  it("refuses other users, closed windows, checked predictions and bad input", async () => {
    const signal = await extracted();
    await request(app).post(`/api/signals/${signal.id}/prediction/confirm`).set(auth(other)).send({}).expect(404);
    await request(app).post(`/api/signals/${signal.id}/prediction/confirm`).set(auth(advisor)).send({ direction: "sideways" }).expect(400);
    await request(app).post(`/api/signals/${signal.id}/prediction/confirm`).set(auth(advisor)).send({ targetPrice: -5 }).expect(400);

    const old = await extracted();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 25 * 3600000);
    try {
      const res = await request(app).post(`/api/signals/${old.id}/prediction/confirm`).set(auth(advisor)).send({}).expect(409);
      expect(res.body.message).toMatch(/24-hour window/);
    } finally { vi.useRealTimers(); }

    const checked = await extracted({ actualPrice: 120, predictionAccuracy: 100, predictionResult: "correct", predictionCheckedAt: new Date().toISOString() });
    await request(app).post(`/api/signals/${checked.id}/prediction/confirm`).set(auth(advisor)).send({ direction: "down" }).expect(409);
  });

  it("the store still refuses to rewrite locked terms outside a correction", async () => {
    const signal = await extracted();
    await expect(store.updateSignalPrediction(signal.id, { predictionDirection: "down" })).rejects.toMatchObject({ code: "PREDICTION_HISTORY_LOCKED" });
  });
});
