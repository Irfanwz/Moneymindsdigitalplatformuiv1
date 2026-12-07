import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const ai = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("../server/services/aiConfigStore.js", async (original) => ({
  ...(await original()),
  saveAiConfig: ai.save,
  getAiConfigForAdmin: vi.fn(async () => ({})),
}));
const { createApp } = await import("../server/app.js");
const { createMemoryStore } = await import("../server/store/memoryStore.js");
const { createToken } = await import("../server/auth.js");

let app, store, admin;
beforeEach(async () => {
  ai.save.mockReset();
  ai.save.mockResolvedValue({ saved: true });
  store = createMemoryStore();
  admin = await store.ensureAdminAccount({ fullName: "Root Admin", email: "root@example.test", passwordHash: "x" });
  app = createApp(store, { backgroundJobs: false });
});
const put = (body) => request(app).put("/api/admin/ai-config").set({ Cookie: `mm_token=${createToken(admin)}` }).send(body);

describe("NEW-10 AI settings change history", () => {
  it("records who changed which setting, and never the key values", async () => {
    await put({ groqModel: "openai/gpt-oss-20b", dailyTokenLimit: 5000, groqKey: "gsk_SUPER_SECRET_VALUE" }).expect(200);
    const events = (await store.listAdminAudit()).filter((e) => e.action === "ai_config.update");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: admin.id, actorName: "Root Admin", targetId: "ai_provider_config" });
    expect(events[0].details.changed).toEqual({ groqModel: "openai/gpt-oss-20b", dailyTokenLimit: 5000, groqKey: "replaced" });
    expect(JSON.stringify(events)).not.toContain("SUPER_SECRET");
  });

  it("keeps a history of every change and marks cleared keys", async () => {
    await put({ activeProvider: "groq" }).expect(200);
    await put({ geminiKey: "__CLEAR__" }).expect(200);
    const events = (await store.listAdminAudit()).filter((e) => e.action === "ai_config.update");
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.details.changed)).toEqual(expect.arrayContaining([{ activeProvider: "groq" }, { geminiKey: "cleared" }]));
  });

  it("a rejected save leaves no audit entry", async () => {
    ai.save.mockRejectedValue(Object.assign(new Error("read only"), { status: 501 }));
    await put({ dailyTokenLimit: 1 }).expect(501);
    expect((await store.listAdminAudit()).some((e) => e.action === "ai_config.update")).toBe(false);
  });
});
