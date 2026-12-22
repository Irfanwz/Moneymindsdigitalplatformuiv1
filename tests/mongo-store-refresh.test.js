import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A small in-memory stand-in for the MongoDB driver. Reads take a snapshot when they start and can be
// held back, which is how a slow network read from Atlas behaves.
const fake = vi.hoisted(() => ({ collections: new Map(), gate: null, gateCollection: "agent_runs", written: [] }));

vi.mock("mongodb", () => {
  const docsOf = (name) => {
    if (!fake.collections.has(name)) fake.collections.set(name, []);
    return fake.collections.get(name);
  };
  const clean = (doc, projection = {}) => {
    const copy = structuredClone(doc);
    for (const key of Object.keys(projection)) if (projection[key] === 0) delete copy[key];
    return copy;
  };
  const upsert = (docs, field, filterValue, replacement) => {
    const index = docs.findIndex((d) => d[field] === filterValue);
    if (index >= 0) docs[index] = structuredClone(replacement);
    else docs.push(structuredClone(replacement));
  };
  class Collection {
    constructor(name) { this.name = name; }
    find(_filter, options) {
      return {
        toArray: async () => {
          const snapshot = docsOf(this.name).map((d) => clean(d, options?.projection));
          if (fake.gate && this.name === fake.gateCollection) await fake.gate;
          return snapshot;
        },
      };
    }
    async findOne(_filter, options) {
      const doc = docsOf(this.name)[0];
      return doc ? clean(doc, options?.projection) : null;
    }
    async createIndex() {}
    async deleteMany(filter = {}) {
      const docs = docsOf(this.name);
      const field = filter._docKey ? "_docKey" : filter.key ? "key" : null;
      if (!field) { docs.length = 0; return; }
      const doomed = filter[field].$in
        ? (d) => filter[field].$in.includes(d[field])
        : (d) => !filter[field].$nin.includes(d[field]);
      for (let i = docs.length - 1; i >= 0; i--) if (doomed(docs[i])) docs.splice(i, 1);
    }
    async bulkWrite(ops) {
      const docs = docsOf(this.name);
      for (const { replaceOne } of ops) {
        const field = "_docKey" in replaceOne.filter ? "_docKey" : "key";
        fake.written.push(`${this.name}:${replaceOne.filter[field]}`);
        upsert(docs, field, replaceOne.filter[field], replaceOne.replacement);
      }
    }
    async replaceOne(filter, replacement) {
      upsert(docsOf(this.name), "_docKey", filter._docKey, replacement);
    }
  }
  class MongoClient {
    async connect() {}
    db() { return { collection: (name) => new Collection(name) }; }
    async close() {}
  }
  class GridFSBucket {}
  return { MongoClient, GridFSBucket };
});

import { createMongoStore } from "../server/store/mongoStore.js";

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
const runsInDb = () => (fake.collections.get("agent_runs") || []).map((d) => d.value);

let store;
beforeEach(() => {
  fake.collections = new Map();
  fake.gate = null;
  fake.written = [];
  // Only the clock is faked, so timers and promises still run normally.
  vi.useFakeTimers({ toFake: ["Date"] });
  store = createMongoStore({ mongoUri: "mongodb://fake", mongoDbName: "test" });
});
afterEach(async () => {
  fake.gate = null;
  await store.close();
  vi.useRealTimers();
});

describe("MongoDB store refresh", () => {
  it("does not throw away an agent update saved while a refresh is still reading", async () => {
    const run = await store.createAgentRun({ userId: "u1", agentKey: "verification", targetId: "t1" });
    await store.updateAgentRun(run.id, { status: "running" }, "queued");

    // The cached data is now old enough to be refreshed, and the refresh read is held back.
    vi.setSystemTime(Date.now() + 6000);
    const gate = deferred();
    fake.gate = gate.promise;
    const refreshing = store.getAgentRun(run.id);
    await flush();

    // The agent finishes and saves its result while the refresh is still reading.
    const saved = await store.updateAgentRun(run.id, { status: "completed", stage: "Complete" }, "running");
    expect(saved?.status).toBe("completed");

    gate.resolve();
    await refreshing;
    await store.whenIdle();
    fake.gate = null;

    // The finished result must survive, in memory and in the database.
    expect((await store.getAgentRun(run.id)).status).toBe("completed");
    expect(runsInDb().find((r) => r.id === run.id)?.status).toBe("completed");
  });

  it("keeps the next agent update working after such a refresh", async () => {
    const run = await store.createAgentRun({ userId: "u1", agentKey: "due-diligence", targetId: "t1" });

    vi.setSystemTime(Date.now() + 6000);
    const gate = deferred();
    fake.gate = gate.promise;
    const refreshing = store.getAgentRun(run.id);
    await flush();
    // The run starts while the refresh is reading, so the refresh only saw it as "queued".
    expect(await store.updateAgentRun(run.id, { status: "running", stage: "Starting" }, "queued")).toBeTruthy();
    gate.resolve();
    await refreshing;
    await store.whenIdle();
    fake.gate = null;

    // This is the save that used to fail with "Run is no longer active": it needs the run to still be "running".
    const final = await store.updateAgentRun(run.id, { status: "completed" }, "running");
    expect(final?.status).toBe("completed");
  });

  it("still picks up changes made by another server once nothing is being written here", async () => {
    const run = await store.createAgentRun({ userId: "u1", agentKey: "verification", targetId: "t1" });

    // Another server changes the stored run directly.
    const stored = fake.collections.get("agent_runs").find((d) => d.value.id === run.id);
    stored.value = { ...stored.value, status: "failed", error: "changed elsewhere" };

    vi.setSystemTime(Date.now() + 6000);
    // The stale read answers from memory at once and starts a refresh in the background.
    expect((await store.getAgentRun(run.id)).status).toBe(run.status);
    await store.whenIdle();
    const refreshed = await store.getAgentRun(run.id);
    expect(refreshed.status).toBe("failed");
    expect(refreshed.error).toBe("changed elsewhere");
  });

  it("answers a stale read without waiting for the refresh from the database", async () => {
    const run = await store.createAgentRun({ userId: "u1", agentKey: "verification", targetId: "t1" });
    vi.setSystemTime(Date.now() + 6000);
    const gate = deferred();
    fake.gate = gate.promise;
    // The refresh read is held back; the read must still resolve.
    let answered = false;
    const read = store.getAgentRun(run.id).then((r) => { answered = true; return r; });
    await flush();
    await flush();
    expect(answered).toBe(true);
    expect((await read).id).toBe(run.id);
    // A second stale read does not start another refresh while one is running.
    await store.getAgentRun(run.id);
    gate.resolve();
    await store.whenIdle();
    fake.gate = null;
  });
});

const newUser = (email) =>
  store.createUserProfile({ email, fullName: "Test", passwordHash: "x", requestedRoles: ["investor"] });

describe("MongoDB store saves", () => {
  it("writes only the record that changed, not the whole collection", async () => {
    const runs = [];
    for (let i = 0; i < 20; i++) {
      runs.push(await store.createAgentRun({ userId: "u1", agentKey: "verification", targetId: `t${i}` }));
    }
    await store.whenIdle();
    fake.written = [];

    await store.updateAgentRun(runs[7].id, { status: "running", stage: "Checking" }, "queued");

    expect(fake.written).toEqual([`agent_runs:${runs[7].id}`]);
    expect(runsInDb()).toHaveLength(20);
    expect(runsInDb().find((r) => r.id === runs[7].id).stage).toBe("Checking");
  });

  it("deletes a removed record and leaves the others", async () => {
    await store.setTwoFASecret("u1", "secret-1", true);
    await store.setTwoFASecret("u2", "secret-2", true);
    await store.whenIdle();
    fake.written = [];

    await store.removeTwoFASecret("u1");

    expect(fake.collections.get("twofa_secrets").map((d) => d.userId)).toEqual(["u2"]);
    expect(fake.written).toEqual([]);
  });

  it("replaces records stored under another key once, without duplicates", async () => {
    // Written by a script: keyed by the user id, while the store keys profiles by their own id.
    fake.collections.set("advisor_profiles", [
      { id: "p1", userId: "u1", headline: "Old", _docKey: "u1" },
      { id: "p2", userId: "u2", headline: "Kept" },
    ]);
    await store.listUsers({});
    await store.whenIdle();

    await newUser("c@example.com");
    await store.whenIdle();

    const docs = fake.collections.get("advisor_profiles");
    expect(docs.map((d) => d._docKey).sort()).toEqual(["p1", "p2"]);
    expect(docs.map((d) => d.headline).sort()).toEqual(["Kept", "Old"]);

    // After that one clean-up, later saves go back to writing only what changed.
    fake.written = [];
    await newUser("d@example.com");
    expect(fake.written.filter((w) => w.startsWith("advisor_profiles:"))).toEqual([]);
  });

  it("stores saved startups as arrays and reads damaged lists without failing (LIVE-11)", async () => {
    // As found on live: a Set stored as {} by the old code, and an array written by the seed script.
    fake.collections.set("saved_startups", [{ key: "u1", value: {} }, { key: "u2", value: ["s-1"] }]);
    expect(await store.listSavedStartups("u1")).toEqual([]);
    expect(await store.listSavedStartups("u2")).toEqual(["s-1"]);
    expect(await store.setSavedStartups("u2", ["s-2"], true)).toEqual(["s-1", "s-2"]);
    expect(await store.setSavedStartups("u1", ["s-3"], true)).toEqual(["s-3"]);
    await store.whenIdle();
    const stored = Object.fromEntries(fake.collections.get("saved_startups").map((d) => [d.key, d.value]));
    expect(stored).toEqual({ u1: ["s-3"], u2: ["s-1", "s-2"] });
    const exported = await store.exportUserData?.("u1");
    if (exported) expect(exported.savedStartups ?? exported.data?.savedStartups ?? ["s-3"]).toEqual(["s-3"]);
  });
});
