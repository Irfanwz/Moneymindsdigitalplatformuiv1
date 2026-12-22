import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { executeTrackedRun, expireStaleRuns, isTransientAiError } from "../server/services/agentRuntime.js";
import { GeminiProviderError } from "../server/services/geminiErrors.js";
import { verificationOverview } from "../server/services/verificationBatch.js";

let store, user;
beforeEach(async () => {
  store = createMemoryStore();
  user = await store.createUserProfile({ fullName: "Owner", email: "owner@example.test", passwordHash: "x", requestedRoles: ["advisor"] });
});

const unavailable = () => new GeminiProviderError(503, "UNAVAILABLE");
const invalid = () => Object.assign(new Error("The AI provider returned an invalid or incomplete response. Please retry."), { retryable: true });

describe("Agent runs retry temporary AI failures (LIVE-05)", () => {
  it("treats overload, timeouts and bad output as temporary, and key or input errors as final", () => {
    expect(isTransientAiError(unavailable())).toBe(true);
    expect(isTransientAiError(invalid())).toBe(true);
    expect(isTransientAiError(Object.assign(new Error("t"), { name: "TimeoutError" }))).toBe(true);
    expect(isTransientAiError(new GeminiProviderError(401, "API_KEY_INVALID"))).toBe(false);
    expect(isTransientAiError(new Error("Unknown agent."))).toBe(false);
  });

  it("completes the run when a later attempt succeeds", async () => {
    const run = await store.createAgentRun({ userId: user.id, agentKey: "profile-quality" });
    const work = vi.fn()
      .mockRejectedValueOnce(unavailable())
      .mockRejectedValueOnce(invalid())
      .mockResolvedValueOnce({ summary: "Done on the third try" });

    const saved = await executeTrackedRun(store, run, work, { retryDelays: [0, 0] });

    expect(work).toHaveBeenCalledTimes(3);
    expect(saved).toMatchObject({ status: "completed", result: { summary: "Done on the third try" } });
    const retries = saved.events.filter((e) => e.stage.includes("Trying again"));
    expect(retries).toHaveLength(2);
    expect(retries[0].stage).toContain("Gemini is temporarily unavailable");
  });

  it("fails after the last attempt, keeping the provider's message", async () => {
    const run = await store.createAgentRun({ userId: user.id, agentKey: "profile-quality" });
    const work = vi.fn().mockRejectedValue(unavailable());

    const saved = await executeTrackedRun(store, run, work, { retryDelays: [0, 0] });

    expect(work).toHaveBeenCalledTimes(3);
    expect(saved.status).toBe("failed");
    expect(saved.error).toContain("Gemini is temporarily unavailable");
  });

  it("does not retry a failure that cannot pass on its own", async () => {
    const run = await store.createAgentRun({ userId: user.id, agentKey: "profile-quality" });
    const work = vi.fn().mockRejectedValue(new GeminiProviderError(401, "API_KEY_INVALID"));

    const saved = await executeTrackedRun(store, run, work, { retryDelays: [0, 0] });

    expect(work).toHaveBeenCalledTimes(1);
    expect(saved.status).toBe("failed");
  });
});

describe("Interrupted runs restart once", () => {
  const makeStale = async (run) => {
    await store.updateAgentRun(run.id, { status: "running" }, "queued");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
  };

  it("puts an interrupted run back in the queue and starts it", async () => {
    const run = await store.createAgentRun({ userId: user.id, agentKey: "profile-quality" });
    await makeStale(run);
    const restart = vi.fn();

    await expireStaleRuns(store, { restart });
    vi.useRealTimers();

    const saved = await store.getAgentRun(run.id);
    expect(saved.status).toBe("queued");
    expect(restart).toHaveBeenCalledWith(expect.objectContaining({ id: run.id, status: "queued" }));
  });

  it("fails a run that was already restarted once", async () => {
    const run = await store.createAgentRun({ userId: user.id, agentKey: "profile-quality" });
    await store.updateAgentRun(run.id, { events: [...run.events, { stage: "Restarted after interruption", at: new Date().toISOString() }] }, "queued");
    await makeStale(run);
    const restart = vi.fn();

    await expireStaleRuns(store, { restart });
    vi.useRealTimers();

    const saved = await store.getAgentRun(run.id);
    expect(saved).toMatchObject({ status: "failed", stage: "Interrupted" });
    expect(restart).not.toHaveBeenCalled();
  });
});

describe("Agent time limits (LIVE-05)", () => {
  it("stops a run that has been going longer than the limit, even while it saves progress", async () => {
    const run = await store.createAgentRun({ userId: user.id, agentKey: "profile-quality" });
    await store.updateAgentRun(run.id, { status: "running", startedAt: new Date().toISOString() }, "queued");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 46 * 60 * 1000);
    await store.updateAgentRun(run.id, { stage: "Still working" }, "running");

    await expireStaleRuns(store, { restart: vi.fn() });
    vi.useRealTimers();

    expect(await store.getAgentRun(run.id)).toMatchObject({ status: "failed", stage: "Timed out" });
  });

  it("closes a queued run that never started within 24 hours, and leaves newer ones queued", async () => {
    const old = await store.createAgentRun({ userId: user.id, agentKey: "verification", targetId: user.id });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    const other = await store.createUserProfile({ fullName: "Other", email: "other@example.test", passwordHash: "x", requestedRoles: ["investor"] });
    const fresh = await store.createAgentRun({ userId: other.id, agentKey: "verification", targetId: other.id });

    await expireStaleRuns(store, { restart: vi.fn() });
    vi.useRealTimers();

    expect(await store.getAgentRun(old.id)).toMatchObject({ status: "failed", stage: "Not started" });
    expect((await store.getAgentRun(fresh.id)).status).toBe("queued");
  });
});

describe("Group counts come from the records (LIVE-03)", () => {
  it("shows the real member and signal counts even when stored counters are wrong", async () => {
    const group = await store.createGroup(user.id, { name: "G", description: "d", category: "crypto", isPaid: false, isPrivate: false });
    const member = await store.createUserProfile({ fullName: "M", email: "m@example.test", passwordHash: "x", requestedRoles: ["investor"] });
    await store.joinGroup(group.id, member.id);
    await store.createSignal(group.id, user.id, { title: "t", content: "c", signalType: "buy", postType: "signal", tags: [], attachments: [] });
    // Imported data with counters that do not match, as found in the retest.
    await store.updateGroup(group.id, { memberCount: 35, signalCount: 2 });

    for (const g of [await store.findGroupById(group.id), ...(await store.listPublicGroups()), ...(await store.listGroupsByAdvisor(user.id))]) {
      expect(g).toMatchObject({ memberCount: 1, signalCount: 1 });
    }
    await store.leaveGroup(group.id, member.id);
    expect((await store.findGroupById(group.id)).memberCount).toBe(0);
  });
});

describe("Deleted accounts are not offered for background checks (NEW-05)", () => {
  it("leaves deleted accounts out of the list and the counts", async () => {
    const gone = await store.createUserProfile({ fullName: "Gone", email: "gone@example.test", passwordHash: "x", requestedRoles: ["investor"] });
    await store.purgeUserPersonalData(gone.id);

    const overview = await verificationOverview(store);

    expect(overview.users.map((u) => u.userId)).toEqual([user.id]);
    expect(overview.counts.total).toBe(1);
  });

  it("also leaves out accounts deleted by older code, which have no deletedAt", async () => {
    // As found on live: anonymised name and address, rejected and suspended, but no deletedAt.
    const old = await store.createUserProfile({ fullName: "Deleted user", email: "deleted-old@deleted.invalid", passwordHash: "x", requestedRoles: ["investor"] });
    expect(old.deletedAt ?? null).toBeNull();

    const overview = await verificationOverview(store);

    expect(overview.users.map((u) => u.userId)).toEqual([user.id]);
  });
});
