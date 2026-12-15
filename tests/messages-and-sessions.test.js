import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createToken, hashPassword } from "../server/auth.js";
import { config } from "../server/config.js";

vi.mock("../server/email.js", () => ({
  sendApprovalEmail: vi.fn(), sendRejectionEmail: vi.fn(), sendWelcomeEmail: vi.fn(),
  sendLoginOtpEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendPaymentReceiptEmail: vi.fn(),
}));

let app, store, alice, bob, carol, advisor, connection;
const auth = (u) => ({ Cookie: `mm_token=${createToken(u)}` });
const inHours = (h) => new Date(Date.now() + h * 3600_000).toISOString();

beforeEach(async () => {
  config.adminTwoFactorRequired = false;
  store = createMemoryStore();
  const make = async (name, roles) => {
    const u = await store.createUserProfile({ fullName: name, email: `${name.toLowerCase()}@example.test`, passwordHash: await hashPassword("Fixture123!"), requestedRoles: roles });
    await store.updateApproval(u.id, { status: "approved", approvedRoles: roles });
    return store.findUserById(u.id);
  };
  alice = await make("Alice", ["investor"]);
  bob = await make("Bob", ["startup"]);
  carol = await make("Carol", ["investor"]);
  advisor = await make("Adele", ["advisor"]);
  connection = await store.createConnection(alice.id, bob.id, "hi");
  app = createApp(store, { backgroundJobs: false });
});

describe("messages", () => {
  const send = (u, id, body) => request(app).post(`/api/messages/${id}`).set(auth(u)).send({ body });
  it("need an accepted connection", async () => {
    await send(alice, connection.id, "hello").expect(403);
    await store.updateConnectionStatus(connection.id, "accepted");
    await send(alice, connection.id, "hello").expect(201);
  });
  it("are private to the two people and mark as read when opened", async () => {
    await store.updateConnectionStatus(connection.id, "accepted");
    await send(alice, connection.id, "first").expect(201);
    await send(alice, connection.id, "second").expect(201);
    await send(carol, connection.id, "intruder").expect(404);
    await request(app).get(`/api/messages/${connection.id}`).set(auth(carol)).expect(404);
    const list = await request(app).get("/api/messages/conversations").set(auth(bob)).expect(200);
    expect(list.body.conversations[0]).toMatchObject({ otherUserName: "Alice", unread: 2 });
    const thread = await request(app).get(`/api/messages/${connection.id}`).set(auth(bob)).expect(200);
    expect(thread.body.messages.map((m) => [m.body, m.fromMe])).toEqual([["first", false], ["second", false]]);
    const after = await request(app).get("/api/messages/conversations").set(auth(bob));
    expect(after.body.conversations[0].unread).toBe(0);
    // One notification for the burst, not two.
    expect((await store.listNotificationsByUser(bob.id)).filter((n) => n.title === "New message")).toHaveLength(1);
  });
  it("reject empty or oversized text, and end when the other person deletes their account", async () => {
    await store.updateConnectionStatus(connection.id, "accepted");
    await send(alice, connection.id, "   ").expect(400);
    await send(alice, connection.id, "x".repeat(2001)).expect(400);
    await store.purgeUserPersonalData(bob.id);
    // Deleting an account removes its connections, so the conversation is gone.
    await send(alice, connection.id, "still there?").expect(404);
  });
});

describe("sessions", () => {
  const ask = (u, extra = {}) => request(app).post("/api/sessions").set(auth(u)).send({ advisorId: advisor.id, startsAt: inHours(48), durationMinutes: 30, topic: "Series A planning", ...extra });
  it("are requested, accepted and visible to both sides", async () => {
    const made = await ask(alice).expect(201);
    expect(made.body.session.status).toBe("requested");
    expect((await store.listNotificationsByUser(advisor.id)).some((n) => n.title === "New session request")).toBe(true);
    await request(app).patch(`/api/sessions/${made.body.session.id}`).set(auth(alice)).send({ action: "accept" }).expect(403);
    await request(app).patch(`/api/sessions/${made.body.session.id}`).set(auth(advisor)).send({ action: "accept" }).expect(200);
    const mine = await request(app).get("/api/sessions").set(auth(alice)).expect(200);
    expect(mine.body.sessions[0]).toMatchObject({ status: "accepted", advisorName: "Adele", role: "requester" });
    await request(app).get("/api/sessions").set(auth(carol)).expect(200).then((r) => expect(r.body.sessions).toEqual([]));
    await request(app).patch(`/api/sessions/${made.body.session.id}`).set(auth(carol)).send({ action: "cancel" }).expect(404);
  });
  it("check the time, the advisor and double-booking", async () => {
    await ask(alice, { startsAt: inHours(0.2) }).expect(400);
    await ask(alice, { startsAt: inHours(24 * 120) }).expect(400);
    await ask(alice, { durationMinutes: 20 }).expect(400);
    await ask(alice, { advisorId: bob.id }).expect(404);
    await ask(advisor).expect(400);
    const a = await ask(alice).expect(201);
    const b = await ask(carol, { startsAt: new Date(Date.parse(a.body.session.startsAt) + 10 * 60_000).toISOString() }).expect(201);
    await request(app).patch(`/api/sessions/${a.body.session.id}`).set(auth(advisor)).send({ action: "accept" }).expect(200);
    await request(app).patch(`/api/sessions/${b.body.session.id}`).set(auth(advisor)).send({ action: "accept" }).expect(409);
    await request(app).patch(`/api/sessions/${b.body.session.id}`).set(auth(advisor)).send({ action: "decline", note: "busy" }).expect(200);
  });
  it("can be cancelled by either side and limit open requests", async () => {
    const a = await ask(alice).expect(201);
    await request(app).patch(`/api/sessions/${a.body.session.id}`).set(auth(alice)).send({ action: "cancel" }).expect(200);
    await request(app).patch(`/api/sessions/${a.body.session.id}`).set(auth(advisor)).send({ action: "accept" }).expect(409);
    for (let i = 0; i < 3; i++) await ask(alice, { startsAt: inHours(48 + i * 5) }).expect(201);
    await ask(alice, { startsAt: inHours(100) }).expect(429);
  });
  it("are included in the data export and removed on deletion", async () => {
    await ask(alice).expect(201);
    expect((await store.exportUserData(alice.id)).sessions).toHaveLength(1);
    await store.purgeUserPersonalData(alice.id);
    expect(await store.listSessionsForUser(advisor.id)).toEqual([]);
  });
});
