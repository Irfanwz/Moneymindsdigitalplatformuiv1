import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { ranRecently } from "../server/cron/credibilityCron.js";
import { recalculateForAdvisor } from "../server/services/credibilityService.js";

describe("Credibility scoring runs once a day, and quickly (NEW-06)", () => {
  it("a restart does not start another run within 20 hours of the last one", async () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    const runsAt = (iso, status = "completed") => ({ listAgentRuns: async () => [{ agentKey: "credibility", status, createdAt: iso }] });
    expect(await ranRecently(runsAt("2026-12-22T04:30:00Z"), now)).toBe(true);
    expect(await ranRecently(runsAt("2026-12-21T04:30:00Z"), now)).toBe(false);
    expect(await ranRecently(runsAt("2026-12-22T04:30:00Z", "failed"), now)).toBe(false);
    expect(await ranRecently({ listAgentRuns: async () => [] }, now)).toBe(false);
  });

  it("does not rewrite an advisor whose score has not changed", async () => {
    const store = createMemoryStore();
    const u = await store.createUserProfile({ fullName: "A", email: "a@example.test", passwordHash: "x", requestedRoles: ["advisor"] });
    await store.upsertAdvisorProfile(u.id, { title: "Advisor", expertiseAreas: [], industries: [], certifications: [] });
    const write = vi.spyOn(store, "updateAdvisorCredibility");
    await recalculateForAdvisor(u.id, store);
    await recalculateForAdvisor(u.id, store);
    expect(write).not.toHaveBeenCalled(); // no checked predictions: score stays null
  });
});
