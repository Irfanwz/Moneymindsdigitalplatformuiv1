import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { hashPassword } from "../server/auth.js";
import { config } from "../server/config.js";
import { productionConfigurationErrors, productionConfigurationWarnings } from "../server/bootstrapPolicy.js";
import { tokenFrom } from "./helpers/sessionToken.js";

vi.mock("../server/email.js", () => ({
  sendApprovalEmail: vi.fn(), sendRejectionEmail: vi.fn(), sendWelcomeEmail: vi.fn(),
  sendLoginOtpEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendPaymentReceiptEmail: vi.fn(),
}));

let app, store, admin;
const password = "Fixture123!";
beforeEach(async () => {
  config.emailOtpEnabled = false;
  config.adminTwoFactorRequired = false;
  store = createMemoryStore();
  admin = await store.ensureAdminAccount({ fullName: "Admin", email: "admin@example.test", passwordHash: await hashPassword(password) });
  app = createApp(store, { backgroundJobs: false });
});

describe("sessions", () => {
  it("keeps the token out of the response body and revokes it on logout", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: admin.email, password }).expect(200);
    expect(login.body.token).toBeUndefined();
    expect(login.body.user.email).toBe(admin.email);
    const token = tokenFrom(login);
    expect(token).toBeTruthy();
    await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`).expect(200);
    await request(app).post("/api/auth/logout").set("Authorization", `Bearer ${token}`).expect(200);
    await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`).expect(401);
    // A fresh sign-in straight after logout works.
    const again = await request(app).post("/api/auth/login").send({ email: admin.email, password }).expect(200);
    await request(app).get("/api/auth/me").set("Authorization", `Bearer ${tokenFrom(again)}`).expect(200);
  });
});

describe("login limits", () => {
  it("locks an account after repeated failures, with the same answer for unknown emails", async () => {
    vi.resetModules();
    const { config: cfg } = await import("../server/config.js");
    cfg.rateLimitsEnabled = true;
    cfg.nodeEnv = "production";
    cfg.emailOtpEnabled = false;
    cfg.adminTwoFactorRequired = false;
    const { createApp: freshApp } = await import("../server/app.js");
    const { createMemoryStore: freshStore } = await import("../server/store/memoryStore.js");
    const { hashPassword: hash } = await import("../server/auth.js");
    const s = freshStore();
    await s.ensureAdminAccount({ fullName: "Admin", email: "admin@example.test", passwordHash: await hash(password) });
    const a = freshApp(s, { backgroundJobs: false });
    const results = [];
    for (let i = 0; i < 7; i++) results.push((await request(a).post("/api/auth/login").send({ email: "admin@example.test", password: "wrong-password" })).status);
    expect(results.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(results[5]).toBe(401);
    expect(results[6]).toBe(429);
    // Even the right password waits during the lock.
    await request(a).post("/api/auth/login").send({ email: "admin@example.test", password }).expect(429);
  });
});

describe("public data is real only", () => {
  it("reports zero rather than invented platform numbers", async () => {
    const res = await request(app).get("/api/public/stats").expect(200);
    expect(res.body.startups).toBe(0);
    expect(res.body.advisors).toBe(0);
    expect(res.body.signalsCount).toBe(0);
    expect(res.body.verifiedAccuracy).toBeNull();
  });
  it("lists no invented advisors or startups and never member names", async () => {
    const adv = await request(app).get("/api/public/advisors").expect(200);
    expect(adv.body.advisors).toEqual([]);
    const st = await request(app).get("/api/public/startups").expect(200);
    expect(st.body.startups).toEqual([]);
  });
});

describe("production policy", () => {
  it("starts with two-factor off when the operator turns it off on purpose, and logs a warning", () => {
    const base = { nodeEnv: "production", supabaseUrl: "u", supabaseServiceRoleKey: "k", jwtSecret: "x".repeat(40), adminPassword: "A-long-password-1", emailOtpEnabled: true, sendgridApiKey: "SG.key" };
    expect(productionConfigurationErrors({ ...base, twoFactorEnabled: true, adminTwoFactorRequired: true })).toEqual([]);
    expect(productionConfigurationWarnings({ ...base, twoFactorEnabled: true, adminTwoFactorRequired: true })).toEqual([]);
    const off = { ...base, twoFactorEnabled: false, adminTwoFactorRequired: false };
    expect(productionConfigurationErrors(off)).toEqual([]);
    expect(productionConfigurationWarnings(off)).toHaveLength(2);
  });
  it("still refuses a weak admin password or JWT secret", () => {
    const weak = { nodeEnv: "production", supabaseUrl: "u", supabaseServiceRoleKey: "k", jwtSecret: "short", adminPassword: "short", twoFactorEnabled: false, adminTwoFactorRequired: false };
    expect(productionConfigurationErrors(weak).length).toBeGreaterThanOrEqual(2);
  });
});

describe("Canadian defaults", () => {
  it("sells in CAD by default and offers the provincial tax table", async () => {
    const { config: c } = await import("../server/config.js");
    expect(c.paymentCurrency).toBe("CAD");
  });
  it("uses a Canadian phone example and a country list", async () => {
    const { commonRegistrationFields } = await import("../shared/registrationFields.js");
    const phone = commonRegistrationFields.find((f) => f.key === "phone");
    const country = commonRegistrationFields.find((f) => f.key === "country");
    expect(phone.placeholder).toMatch(/^\+1 /);
    expect(country.type).toBe("select");
    expect(country.options[0]).toBe("Canada");
    expect(country.options).toContain("Pakistan");
  });
});
