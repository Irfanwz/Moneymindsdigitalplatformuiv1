import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createToken, hashPassword } from "../server/auth.js";

// Regression (found in the full product test): the Create Training form defaults to "Paid", and an
// empty price used to save a paid course priced at 0 that nobody could buy or join.
let app, advisor;
const cookie = () => ({ Cookie: `mm_token=${createToken(advisor)}` });
const create = (body) => request(app).post("/api/trainings").set(cookie()).send({ title: "Options Basics", description: "Intro.", type: "free", capacity: 10, ...body });

beforeEach(async () => {
  const store = createMemoryStore();
  const made = await store.createUserProfile({ fullName: "Adv", email: "adv@example.test", passwordHash: await hashPassword("Passw0rd!123"), requestedRoles: ["advisor"] });
  await store.updateApproval(made.id, { status: "approved", approvedRoles: ["advisor"] });
  advisor = await store.findUserById(made.id);
  app = createApp(store, { backgroundJobs: false });
});

describe("training rules", () => {
  it("a paid course must have a price", async () => {
    for (const price of [undefined, "", 0, "0", -5, "abc"]) {
      const res = await create({ type: "paid", price });
      expect(res.status, `price ${price}`).toBe(400);
      expect(res.body.message).toMatch(/price/i);
    }
    expect((await create({ type: "paid", price: 499 }).expect(201)).body.training).toMatchObject({ type: "paid", price: 499 });
  });
  it("a free course ignores any price and is always free", async () => {
    expect((await create({ type: "free", price: 50 }).expect(201)).body.training.price).toBe(0);
    await create({ type: "free", price: -3 }).expect(400);
  });
  it("seats must be between 1 and 10,000; text fields have limits", async () => {
    for (const capacity of [0, -1, 10001]) await create({ capacity }).expect(400);
    await create({ capacity: 10000 }).expect(201);
    await create({ title: "x".repeat(201) }).expect(400);
    await create({ description: "x".repeat(5001) }).expect(400);
    await create({ schedule: "x".repeat(201) }).expect(400);
  });
  it("the same rules apply when editing", async () => {
    const id = (await create({}).expect(201)).body.training.id;
    await request(app).put(`/api/trainings/${id}`).set(cookie()).send({ title: "Options Basics", type: "paid", price: 0, capacity: 10 }).expect(400);
    await request(app).put(`/api/trainings/${id}`).set(cookie()).send({ title: "Options Basics", type: "paid", price: 99, capacity: 10 }).expect(200);
  });
});
