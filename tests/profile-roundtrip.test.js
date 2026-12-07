import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createToken } from "../server/auth.js";
import { seedDemoProfiles } from "../server/seed.js";

// Regression (found in the full product test): saving a profile that already exists must always work,
// including social handles such as "@yourname" which the screens themselves suggest.
describe("profile round trip: whatever the screens load can be saved again", () => {
  it("saves every seeded role profile unchanged", async () => {
    const store = createMemoryStore();
    await seedDemoProfiles(store);
    const app = createApp(store, { backgroundJobs: false });
    const user = await store.findUserByEmail("demo@moneyminds.com");
    const cookie = { Cookie: `mm_token=${createToken(user)}` };
    for (const role of ["startup", "investor", "advisor"]) {
      const current = (await request(app).get(`/api/${role}/profile`).set(cookie).expect(200)).body.profile;
      const saved = await request(app).put(`/api/${role}/profile`).set(cookie).send(current);
      expect(saved.status, `${role}: ${JSON.stringify(saved.body)}`).toBe(200);
    }
  });
  it("accepts a twitter handle in every common form and still rejects junk", async () => {
    const store = createMemoryStore();
    await seedDemoProfiles(store);
    const app = createApp(store, { backgroundJobs: false });
    const cookie = { Cookie: `mm_token=${createToken(await store.findUserByEmail("jordan.lee@demo.com"))}` };
    const current = (await request(app).get("/api/startup/profile").set(cookie)).body.profile;
    for (const twitter of ["@greengrid", "greengrid", "https://x.com/greengrid", "twitter.com/greengrid", ""]) {
      expect((await request(app).put("/api/startup/profile").set(cookie).send({ ...current, twitter })).status, twitter).toBe(200);
    }
    for (const twitter of ["not a handle!", "@@@", "<script>"]) {
      expect((await request(app).put("/api/startup/profile").set(cookie).send({ ...current, twitter })).status, twitter).toBe(400);
    }
  });
});
