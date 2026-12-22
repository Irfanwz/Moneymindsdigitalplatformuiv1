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

async function member(email, role, { demo = false } = {}) {
  const user = await store.createUserProfile({ fullName: email.split("@")[0], email, passwordHash: await hashPassword(password), requestedRoles: [role] });
  await store.updateApproval(user.id, { status: "approved", approvedRoles: [role], adminNotes: "", approvedBy: admin.id });
  if (role === "advisor") await store.upsertAdvisorProfile(user.id, { title: "Advisor", specialization: "Planning", yearsExperience: "5", linkedin: "https://www.linkedin.com/in/fixture", expertiseAreas: [], certifications: [], industries: [], languages: [], primaryTickers: [], isPublic: !demo });
  if (role === "startup") await store.upsertStartupProfile(user.id, { companyName: `${email} Co`, industry: "Technology", description: "Fixture startup", categories: [], teamMembers: [], isPublic: !demo });
  if (role === "investor") await store.upsertInvestorProfile(user.id, { investorType: "Individual", title: "Investor", investmentThesis: "Fixture", industries: [] });
  if (demo) shared.users.find((u) => u.id === user.id).isDemo = true;
  return user;
}

const login = async (email) => tokenFrom(await request(app).post("/api/auth/login").send({ email, password }).expect(200));

beforeEach(async () => {
  config.emailOtpEnabled = false;
  config.adminTwoFactorRequired = false;
  shared = { users: [] };
  store = createMemoryStore(shared);
  admin = await store.ensureAdminAccount({ fullName: "Admin", email: "admin@example.test", passwordHash: await hashPassword(password) });
  app = createApp(store, { backgroundJobs: false });
});

describe("demo accounts", () => {
  it("can sign in but are left out of the public directory and statistics", async () => {
    const realAdvisor = await member("real.advisor@example.test", "advisor");
    const demoAdvisor = await member("advisor.1@moneyminds-seed.local", "advisor", { demo: true });
    const realStartup = await member("real.startup@example.test", "startup");
    await member("startup.1@moneyminds-seed.local", "startup", { demo: true });
    await member("investor.1@moneyminds-seed.local", "investor", { demo: true });

    // Demo logins keep working.
    expect(await login("advisor.1@moneyminds-seed.local")).toBeTruthy();
    expect(await login("investor.1@moneyminds-seed.local")).toBeTruthy();

    const advisors = (await request(app).get("/api/public/advisors").expect(200)).body.advisors;
    expect(advisors.map((a) => a.userId)).toEqual([realAdvisor.id]);
    expect(advisors.some((a) => a.userId === demoAdvisor.id)).toBe(false);

    const startups = (await request(app).get("/api/public/startups").expect(200)).body;
    expect(startups.totalCount).toBe(1);
    expect(startups.startups.map((s) => s.name)).toEqual([`${realStartup.email} Co`]);

    const stats = (await request(app).get("/api/public/stats").expect(200)).body;
    expect(stats).toMatchObject({ totalUsers: 2, advisors: 1, startups: 1, investors: 0 });

    const token = await login(realStartup.email);
    await request(app).get(`/api/advisors/${demoAdvisor.id}/public-profile`).set("Authorization", `Bearer ${token}`).expect(404);
  });

  it("keeps an advisor who hid the profile out of the public directory", async () => {
    const hidden = await member("hidden.advisor@example.test", "advisor");
    await store.upsertAdvisorProfile(hidden.id, { title: "Advisor", specialization: "Planning", yearsExperience: "5", linkedin: "https://www.linkedin.com/in/fixture", expertiseAreas: [], certifications: [], industries: [], languages: [], primaryTickers: [], isPublic: false });
    const advisors = (await request(app).get("/api/public/advisors").expect(200)).body.advisors;
    expect(advisors.some((a) => a.userId === hidden.id)).toBe(false);
  });

  it("shows demo groups only to administrators and demo accounts", async () => {
    const realAdvisor = await member("real.advisor@example.test", "advisor");
    const demoAdvisor = await member("advisor.2@moneyminds-seed.local", "advisor", { demo: true });
    await member("investor.2@moneyminds-seed.local", "investor", { demo: true });
    const realInvestor = await member("real.investor@example.test", "investor");
    await store.createGroup(realAdvisor.id, { name: "Real group", description: "Real", isPrivate: false, isPaid: false });
    await store.createGroup(demoAdvisor.id, { name: "Demo group", description: "Demo", isPrivate: false, isPaid: false });

    const names = async (email) => (await request(app).get("/api/groups/browse").set("Authorization", `Bearer ${await login(email)}`).expect(200)).body.groups.map((g) => g.name).sort();
    expect(await names(realInvestor.email)).toEqual(["Real group"]);
    expect(await names("investor.2@moneyminds-seed.local")).toEqual(["Demo group", "Real group"]);
    expect(await names(admin.email)).toEqual(["Demo group", "Real group"]);
  });
});
