import { describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "./helpers/fakeSupabase.js";

const fake = vi.hoisted(() => ({ client: null }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => fake.client }));
const { createSupabaseStore } = await import("../server/store/supabaseStore.js");

function setup() {
  fake.client = createFakeSupabase({
    advisor_groups: [{ id: "g1", advisor_id: "a1", member_count: 0 }],
    trainings: [{ id: "t1", advisor_id: "a1", enrolled: 0 }],
  }, { advisor_group_members: ["group_id", "user_id"], training_enrollments: ["training_id", "user_id"] });
  return { store: createSupabaseStore({ supabaseUrl: "http://fake", supabaseServiceRoleKey: "fake" }), db: fake.client.db };
}

describe("UAT-119 group member counter (Supabase store)", () => {
  it("join, repeat join, leave, rejoin gives 1, 1, 0, 1", async () => {
    const { store, db } = setup();
    const count = () => db.advisor_groups[0].member_count;
    const seen = [];
    await store.joinGroup("g1", "u1"); seen.push(count());
    await store.joinGroup("g1", "u1"); seen.push(count());
    await store.leaveGroup("g1", "u1"); seen.push(count());
    await store.joinGroup("g1", "u1"); seen.push(count());
    expect(seen).toEqual([1, 1, 0, 1]);
  });

  it("removing a member and leaving by a non-member never drives the count negative or stale", async () => {
    const { store, db } = setup();
    await store.joinGroup("g1", "u1");
    await store.joinGroup("g1", "u2");
    expect(db.advisor_groups[0].member_count).toBe(2);
    await store.removeGroupMember("g1", "u1");
    await store.leaveGroup("g1", "nobody");
    expect(db.advisor_groups[0].member_count).toBe(1);
  });
});

describe("UAT-173 course re-enrolment (Supabase store)", () => {
  it("keeps learner progress when enrolling again", async () => {
    const { store, db } = setup();
    await store.enrollInTraining("t1", "u1");
    await store.updateEnrollmentProgress("t1", "u1", 60);
    const again = await store.enrollInTraining("t1", "u1");
    expect(again.progress).toBe(60);
    expect(db.training_enrollments).toHaveLength(1);
    expect(db.training_enrollments[0].progress).toBe(60);
  });

  it("keeps the enrolled counter equal to the real number of learners", async () => {
    const { store, db } = setup();
    await store.enrollInTraining("t1", "u1");
    await store.enrollInTraining("t1", "u1");
    await store.enrollInTraining("t1", "u2");
    expect(db.trainings[0].enrolled).toBe(2);
    await store.unenrollFromTraining("t1", "u1");
    expect(db.trainings[0].enrolled).toBe(1);
  });
});

describe("NEW-8 saved startups and F-GRP-11 disclosure (Supabase store)", () => {
  it("stores the watchlist per investor, idempotently", async () => {
    const { store, db } = setup();
    fake.client.db.saved_startups = [];
    // The fake needs the composite key to behave like the real primary key.
    const idempotent = createFakeSupabase({ saved_startups: [] }, { saved_startups: ["user_id", "startup_id"] });
    fake.client = idempotent;
    const s = createSupabaseStore({ supabaseUrl: "http://fake", supabaseServiceRoleKey: "fake" });
    expect(await s.setSavedStartups("u1", ["a", "b"], true)).toEqual(expect.arrayContaining(["a", "b"]));
    await s.setSavedStartups("u1", ["a"], true);
    expect(idempotent.db.saved_startups).toHaveLength(2);
    expect(await s.setSavedStartups("u1", ["a"], false)).toEqual(["b"]);
    expect(await s.listSavedStartups("u2")).toEqual([]);
    void store; void db;
  });

  it("saves and reads the conflict-of-interest disclosure on a signal", async () => {
    fake.client = createFakeSupabase({ advisor_groups: [{ id: "g1", advisor_id: "a1", member_count: 0, signal_count: 0 }], advisor_signals: [] });
    const s = createSupabaseStore({ supabaseUrl: "http://fake", supabaseServiceRoleKey: "fake" });
    const created = await s.createSignal("g1", "a1", { postType: "signal", title: "T", content: "C", signalType: "buy", targetPrice: "", timeHorizon: "7days", confidenceLevel: "medium", tags: [], notifyMembers: true, conflictDisclosure: "I hold ETH" });
    expect(created.conflictDisclosure).toBe("I hold ETH");
    const updated = await s.updateSignal(created.id, { postType: "signal", title: "T", content: "C", signalType: "buy", targetPrice: "", timeHorizon: "7days", confidenceLevel: "medium", tags: [], notifyMembers: true, conflictDisclosure: "" });
    expect(updated.conflictDisclosure).toBe("");
  });
});
