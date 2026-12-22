import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { hashPassword } from "../server/auth.js";
import { config } from "../server/config.js";
import { tokenFrom } from "./helpers/sessionToken.js";

vi.mock("../server/email.js", () => ({
  sendApprovalEmail: vi.fn(), sendRejectionEmail: vi.fn(), sendWelcomeEmail: vi.fn(),
  sendLoginOtpEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendPaymentReceiptEmail: vi.fn(),
}));

const password = "Fixture123!";
let app, store, shared, admin;

async function member(email, role, { internal = false } = {}) {
  const user = await store.createUserProfile({ fullName: email.split("@")[0], email, passwordHash: await hashPassword(password), requestedRoles: [role] });
  await store.updateApproval(user.id, { status: "approved", approvedRoles: [role], adminNotes: "", approvedBy: admin.id });
  if (role === "advisor") await store.upsertAdvisorProfile(user.id, { title: "Advisor", specialization: "Planning", yearsExperience: "5", linkedin: "https://www.linkedin.com/in/fixture", expertiseAreas: [], certifications: [], industries: [], languages: [], primaryTickers: [], isPublic: !internal });
  if (role === "startup") await store.upsertStartupProfile(user.id, { companyName: `${email} Co`, industry: "Technology", description: "Fixture startup", categories: [], teamMembers: [], isPublic: !internal });
  if (role === "investor") await store.upsertInvestorProfile(user.id, { investorType: "Individual", title: "Investor", investmentThesis: "Fixture", industries: [] });
  if (internal) shared.users.find((u) => u.id === user.id).isInternal = true;
  return user;
}

const login = async (email) => tokenFrom(await request(app).post("/api/auth/login").send({ email, password }).expect(200));

beforeEach(async () => {
  config.emailOtpEnabled = false;
  config.adminTwoFactorRequired = false;
  shared = { users: [], advisorSignals: [] };
  store = createMemoryStore(shared);
  admin = await store.ensureAdminAccount({ fullName: "Admin", email: "admin@example.test", passwordHash: await hashPassword(password) });
  app = createApp(store, { backgroundJobs: false });
});

describe("internal accounts", () => {
  it("can sign in but are left out of the public directory and statistics", async () => {
    const realAdvisor = await member("real.advisor@example.test", "advisor");
    const internalAdvisor = await member("advisor.1@moneyminds-seed.local", "advisor", { internal: true });
    const realStartup = await member("real.startup@example.test", "startup");
    await member("startup.1@moneyminds-seed.local", "startup", { internal: true });
    await member("investor.1@moneyminds-seed.local", "investor", { internal: true });

    // Internal logins keep working.
    expect(await login("advisor.1@moneyminds-seed.local")).toBeTruthy();
    expect(await login("investor.1@moneyminds-seed.local")).toBeTruthy();

    const advisors = (await request(app).get("/api/public/advisors").expect(200)).body.advisors;
    expect(advisors.map((a) => a.userId)).toEqual([realAdvisor.id]);
    expect(advisors.some((a) => a.userId === internalAdvisor.id)).toBe(false);

    const startups = (await request(app).get("/api/public/startups").expect(200)).body;
    expect(startups.totalCount).toBe(1);
    expect(startups.startups.map((s) => s.name)).toEqual([`${realStartup.email} Co`]);

    const stats = (await request(app).get("/api/public/stats").expect(200)).body;
    expect(stats).toMatchObject({ totalUsers: 2, advisors: 1, startups: 1, investors: 0 });

    const token = await login(realStartup.email);
    await request(app).get(`/api/advisors/${internalAdvisor.id}/public-profile`).set("Authorization", `Bearer ${token}`).expect(404);
  });

  it("keeps an advisor who hid the profile out of the public directory", async () => {
    const hidden = await member("hidden.advisor@example.test", "advisor");
    await store.upsertAdvisorProfile(hidden.id, { title: "Advisor", specialization: "Planning", yearsExperience: "5", linkedin: "https://www.linkedin.com/in/fixture", expertiseAreas: [], certifications: [], industries: [], languages: [], primaryTickers: [], isPublic: false });
    const advisors = (await request(app).get("/api/public/advisors").expect(200)).body.advisors;
    expect(advisors.some((a) => a.userId === hidden.id)).toBe(false);
  });

  it("shows internal groups only to administrators and internal accounts", async () => {
    const realAdvisor = await member("real.advisor@example.test", "advisor");
    const internalAdvisor = await member("advisor.2@moneyminds-seed.local", "advisor", { internal: true });
    await member("investor.2@moneyminds-seed.local", "investor", { internal: true });
    const realInvestor = await member("real.investor@example.test", "investor");
    await store.createGroup(realAdvisor.id, { name: "Real group", description: "Real", isPrivate: false, isPaid: false });
    await store.createGroup(internalAdvisor.id, { name: "Internal group", description: "Internal", isPrivate: false, isPaid: false });

    const names = async (email) => (await request(app).get("/api/groups/browse").set("Authorization", `Bearer ${await login(email)}`).expect(200)).body.groups.map((g) => g.name).sort();
    expect(await names(realInvestor.email)).toEqual(["Real group"]);
    expect(await names("investor.2@moneyminds-seed.local")).toEqual(["Internal group", "Real group"]);
    expect(await names(admin.email)).toEqual(["Internal group", "Real group"]);
  });
});

describe("public accuracy figure (LIVE-02)", () => {
  it("ignores results that were never checked against a market price", async () => {
    const advisor = await member("real.advisor@example.test", "advisor");
    const group = await store.createGroup(advisor.id, { name: "Real", description: "Real", isPrivate: false, isPaid: false });
    for (let i = 0; i < 12; i++) {
      const s = await store.createSignal(group.id, advisor.id, { title: `S${i}`, content: "x", postType: "signal", signalType: "buy", tags: [] });
      shared.advisorSignals.find((x) => x.id === s.id).predictionResult = "correct"; // seeded result, no check date
    }
    const res = await request(app).get("/api/public/stats").expect(200);
    expect(res.body.verifiedAccuracy).toBeNull();
  });
});
