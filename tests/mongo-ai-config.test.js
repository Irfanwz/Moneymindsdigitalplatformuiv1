import { afterEach, describe, expect, it } from "vitest";
import { createMongoAiConfigClient } from "../server/store/mongoAiConfig.js";
import { getAiConfig, getAiConfigForAdmin, saveAiConfig, setAiConfigClient } from "../server/services/aiConfigStore.js";

// A tiny in-memory stand-in for one MongoDB collection.
function fakeDb() {
  let doc = null;
  const collection = {
    findOne: async () => (doc ? { _id: "x", ...doc } : null),
    updateOne: async (_f, update) => { doc = { ...(doc || {}), ...update.$set }; },
  };
  return { db: { collection: () => collection }, peek: () => doc };
}

afterEach(() => setAiConfigClient(null));

describe("AI settings on MongoDB", () => {
  it("are editable and stored encrypted, with no migration message", async () => {
    const { db, peek } = fakeDb();
    setAiConfigClient(createMongoAiConfigClient(async () => db));
    const before = await getAiConfigForAdmin();
    expect(before.memoryMode).toBe(false);

    const saved = await saveAiConfig({ groqModel: "openai/gpt-oss-20b", activeProvider: "auto", groqKeys: ["gsk_test_key_value_1234"] }, "admin-1");
    expect(saved.groqModel).toBe("openai/gpt-oss-20b");
    expect(saved.groqKeySet).toBe(true);
    // The key is never stored in plain text and never returned in full.
    expect(JSON.stringify(peek())).not.toContain("gsk_test_key_value_1234");
    expect(JSON.stringify(saved)).not.toContain("gsk_test_key_value_1234");
    const effective = await getAiConfig();
    expect(effective.groqApiKeys).toEqual(["gsk_test_key_value_1234"]);
    expect(effective.keySources.groq).toBe("saved settings");

    // A later model-only save keeps the stored key.
    await saveAiConfig({ geminiModel: "gemini-2.5-flash" }, "admin-1");
    expect((await getAiConfig()).groqApiKeys).toEqual(["gsk_test_key_value_1234"]);
  });

  it("report a clear failure when storage is down instead of switching to environment keys", async () => {
    setAiConfigClient(createMongoAiConfigClient(async () => { throw new Error("down"); }));
    await expect(getAiConfig()).rejects.toMatchObject({ code: "AI_CONFIG_UNAVAILABLE" });
  });
});
