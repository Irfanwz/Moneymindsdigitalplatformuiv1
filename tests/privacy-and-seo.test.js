import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store/memoryStore.js";
import { createToken, hashPassword } from "../server/auth.js";
import { config } from "../server/config.js";
import { isKnownSpaPath, robotsTxt, sitemapXml } from "../server/seo.js";

vi.mock("../server/email.js", () => ({
  sendApprovalEmail: vi.fn(), sendRejectionEmail: vi.fn(), sendWelcomeEmail: vi.fn(),
  sendLoginOtpEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendPaymentReceiptEmail: vi.fn(),
}));

const password = "Fixture123!";
let app, store, admin, member, advisor;
const auth = (u) => ({ Cookie: `mm_token=${createToken(u)}` });

beforeEach(async () => {
  config.emailOtpEnabled = false;
  config.adminTwoFactorRequired = false;
  store = createMemoryStore();
  admin = await store.ensureAdminAccount({ fullName: "Admin", email: "admin@example.test", passwordHash: await hashPassword(password) });
  const make = async (name, roles) => {
    const u = await store.createUserProfile({ fullName: name, email: `${name.toLowerCase().replace(/ /g, ".")}@example.test`, passwordHash: await hashPassword(password), phone: "+1 416 555 0100", location: "Toronto, Canada", bio: "Private bio", requestedRoles: roles });
    await store.updateApproval(u.id, { status: "approved", approvedRoles: roles });
    return store.findUserById(u.id);
  };
  member = await make("Member One", ["investor"]);
  advisor = await make("Advisor One", ["advisor"]);
  await store.createNotification(member.id, { title: "Hello", message: "Private", type: "info" });
  await store.createPayment({ userId: member.id, itemType: "group_monthly", itemId: "g1", amount: 50, currency: "CAD", status: "completed", paymentMethod: "card", transactionRef: "tx-1" }).catch(() => {});
  app = createApp(store, { backgroundJobs: false });
});

describe("download my data", () => {
  it("returns the person's own data and no secrets", async () => {
    const res = await request(app).get("/api/privacy/export").set(auth(member)).expect(200);
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.body.account.email).toBe(member.email);
    expect(res.body.notifications).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(JSON.stringify(res.body)).not.toContain("$2a$");
  });
  it("needs a signed-in user", async () => {
    await request(app).get("/api/privacy/export").expect(401);
  });
});

describe("delete my account", () => {
  const del = (u, body) => request(app).post("/api/privacy/delete-account").set(auth(u)).send(body);
  it("needs the word DELETE and the right password", async () => {
    await del(member, { password }).expect(400);
    await del(member, { confirm: "DELETE", password: "wrong-password" }).expect(401);
    expect((await store.findUserById(member.id)).fullName).toBe("Member One");
  });
  it("removes personal data, keeps financial records, and ends access", async () => {
    const before = (await store.listPaymentsByUser(member.id)).length;
    const res = await del(member, { confirm: "DELETE", password }).expect(200);
    expect(res.body.message).toMatch(/deleted/i);
    const after = await store.findUserById(member.id);
    expect(after.fullName).toBe("Deleted user");
    expect(after.email).toMatch(/@deleted\.invalid$/);
    expect(after.phone).toBeNull();
    expect(after.bio).toBeNull();
    expect(await store.listNotificationsByUser(member.id)).toHaveLength(0);
    expect((await store.listPaymentsByUser(member.id)).length).toBe(before);
    // The old session and the old credentials no longer work.
    await request(app).get("/api/auth/me").set(auth(member)).expect(401);
    await request(app).post("/api/auth/login").send({ email: "member.one@example.test", password }).expect(401);
    const audit = (await store.listAdminAudit()).find((a) => a.action === "privacy.account_deleted");
    expect(audit).toBeTruthy();
    expect(JSON.stringify(audit)).not.toContain("Member One");
  });
  it("refuses administrators and advisors who still own groups", async () => {
    await del(admin, { confirm: "DELETE", password }).expect(403);
    await store.createGroup(advisor.id, { name: "G", description: "d", category: "crypto", isPrivate: false, isPaid: false, joiningFee: "0", monthlyFee: "0" });
    const res = await del(advisor, { confirm: "DELETE", password }).expect(409);
    expect(res.body.code).toBe("DELETION_BLOCKED");
    expect((await store.findUserById(advisor.id)).fullName).toBe("Advisor One");
  });
});

describe("search engine basics", () => {
  it("serves a real sitemap and a robots.txt that points to it", async () => {
    const sm = await request(app).get("/sitemap.xml").expect(200);
    expect(sm.headers["content-type"]).toMatch(/xml/);
    expect(sm.text).toContain("<urlset");
    expect(sm.text).toContain("/blogs/death-of-hype-advisory-ai-truth-logs");
    expect(sm.text).not.toContain("/admin");
    const robots = await request(app).get("/robots.txt").expect(200);
    expect(robots.text).toMatch(/^Sitemap: .+\/sitemap\.xml$/m);
  });
  it("tells real pages from unknown URLs", () => {
    for (const ok of ["/", "/advisors", "/blogs/blog-1", "/investor/dashboard", "/admin/users", "/privacy-policy/"]) expect(isKnownSpaPath(ok), ok).toBe(true);
    for (const bad of ["/nope", "/sitemap", "/wp-admin", "/investor"]) expect(isKnownSpaPath(bad), bad).toBe(false);
    expect(sitemapXml("https://x.test/")).toContain("<loc>https://x.test/advisors</loc>");
    expect(robotsTxt("https://x.test/")).toContain("Sitemap: https://x.test/sitemap.xml");
  });
});
