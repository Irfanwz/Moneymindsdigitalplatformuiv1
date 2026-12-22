import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const mail = vi.hoisted(() => ({ send: vi.fn(async () => {}) }));
vi.mock("@sendgrid/mail", () => ({ default: { setApiKey: vi.fn(), send: mail.send } }));
vi.mock("../server/services/agentService.js", async (original) => ({ ...(await original()), queueSignalAgents: vi.fn() }));

const { createApp } = await import("../server/app.js");
const { createMemoryStore } = await import("../server/store/memoryStore.js");
const { createToken, hashPassword } = await import("../server/auth.js");
const { config } = await import("../server/config.js");
const { shouldSeedDemoAccounts } = await import("../server/bootstrapPolicy.js");
const { computeQuote } = await import("../server/billing.js");

const auth = (user) => ({ Cookie: `mm_token=${createToken(user)}` });
let app, store, advisor, investor, other, admin, admin2, finance;
const saved = { ...config };

async function member(name, roles, password = "Passw0rd!123") {
  const result = await store.createUserProfile({ fullName: name, email: `${name}@example.test`, passwordHash: await hashPassword(password), requestedRoles: roles });
  await store.updateApproval(result.id, { status: "approved", approvedRoles: roles });
  return store.findUserById(result.id);
}

beforeEach(async () => {
  config.paymentCurrency = "USD"; // CAD with provincial tax is the production default; these cases pre-date it
  store = createMemoryStore();
  advisor = await member("advisor", ["advisor"]);
  investor = await member("investor", ["investor"]);
  other = await member("other", ["investor"]);
  admin = await store.ensureAdminAccount({ fullName: "Admin One", email: "admin1@example.test", passwordHash: await hashPassword("AdminPass!12345") });
  admin2 = await store.ensureAdminAccount({ fullName: "Admin Two", email: "admin2@example.test", passwordHash: await hashPassword("AdminPass!12345") });
  finance = await store.ensureAdminAccount({ fullName: "Finance", email: "fin@example.test", passwordHash: await hashPassword("AdminPass!12345") });
  await store.adminMutate(admin.id, "user.admin_role", finance.id, { role: "finance" });
  finance = await store.findUserById(finance.id);
  app = createApp(store, { backgroundJobs: false });
});
afterEach(() => { Object.assign(config, saved); mail.send.mockClear(); vi.restoreAllMocks(); });

describe("N-1 / N-2 / N-3 regressions", () => {
  it("N-1: a paying member can read signal comments (no HTTP 500)", async () => {
    const group = await store.createGroup(advisor.id, { name: "Paid", description: "d", category: "crypto", isPrivate: true, isPaid: true, joiningFee: "10", monthlyFee: "0" });
    await store.recordCheckout({ userId: investor.id, itemType: "group_join", itemId: group.id, amount: 10, currency: "USD", transactionRef: "pay-1" });
    const signal = await store.createSignal(group.id, advisor.id, { title: "Members", content: "x", postType: "signal", signalType: "buy", tags: [] });
    await request(app).get(`/api/signals/${signal.id}/comments`).set(auth(investor)).expect(200);
    await request(app).get(`/api/signals/${signal.id}/comments`).set(auth(other)).expect(404);
  });
  it("N-2: a user's own account response does not include internal reviewer notes", async () => {
    await store.updateApproval(investor.id, { status: "approved", approvedRoles: ["investor"], adminNotes: "internal only" });
    const me = await request(app).get("/api/auth/me").set(auth(investor)).expect(200);
    expect(JSON.stringify(me.body)).not.toContain("internal only");
    expect(me.body.user).not.toHaveProperty("adminNotes");
  });
  it("N-3: unsafe profile links are removed, safe ones kept", async () => {
    const res = await request(app).put("/api/investor/profile").set(auth(investor))
      .send({ investorType: "Angel", website: "javascript:alert(1)", linkedin: "https://linkedin.com/in/someone" }).expect(200);
    expect(res.body.profile.website).toBe("");
    expect(res.body.profile.linkedin).toBe("https://linkedin.com/in/someone");
  });
});

describe("NEW-9 sign-in timing and NEW-12 OTP subject", () => {
  it("unknown and known emails take comparable time", async () => {
    config.rateLimitsEnabled = false;
    const time = async (email) => { const t = process.hrtime.bigint(); await request(app).post("/api/auth/login").send({ email, password: "wrong-password-1" }); return Number(process.hrtime.bigint() - t) / 1e6; };
    const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const known = [], unknown = [];
    for (let i = 0; i < 5; i++) { known.push(await time("investor@example.test")); unknown.push(await time(`nobody${i}@example.test`)); }
    expect(median(known) / median(unknown)).toBeLessThan(3);
    expect(median(unknown) / median(known)).toBeLessThan(3);
  });
});

describe("F-AUTH-07 administrator authenticator", () => {
  it("restricts an admin without an authenticator to enrolment until they enrol", async () => {
    config.adminTwoFactorRequired = true; config.twoFactorEnabled = true; config.rateLimitsEnabled = false; config.emailOtpEnabled = false;
    const login = await request(app).post("/api/auth/login").send({ email: "admin1@example.test", password: "AdminPass!12345" }).expect(200);
    expect(login.body.user.mfaSetupRequired).toBe(true);
    const blocked = await request(app).get("/api/admin/console/audit").set(auth(admin)).expect(403);
    expect(blocked.body.code).toBe("ADMIN_2FA_SETUP_REQUIRED");
    await request(app).get("/api/auth/me").set(auth(admin)).expect(200);
    await request(app).post("/api/2fa/setup").set(auth(admin)).expect(200);
    await store.setTwoFASecret(admin.id, "JBSWY3DPEHPK3PXP", true);
    await request(app).get("/api/admin/console/audit").set(auth(admin)).expect(200);
    await request(app).delete("/api/2fa/disable").set(auth(admin)).send({ code: "123456" }).expect(403);
  });
  it("does not affect ordinary members", async () => {
    config.adminTwoFactorRequired = true;
    await request(app).get("/api/auth/me").set(auth(investor)).expect(200);
  });
});

describe("F-AUTH-15 demo accounts", () => {
  it("are never seeded in production, whatever the flag or store", () => {
    expect(shouldSeedDemoAccounts("production", "true", "memory")).toBe(false);
    expect(shouldSeedDemoAccounts("production", "true", "supabase")).toBe(false);
    expect(shouldSeedDemoAccounts("development", "true", "supabase")).toBe(true);
  });
});

describe("F-ADM-11 two-person approval for super-admin rights", () => {
  const promote = (actor, target) => request(app).post("/api/admin/console/actions").set(auth(actor)).send({ action: "user.admin_role", targetId: target.id, payload: { role: "super_admin" } });
  it("holds the request until a different super admin approves", async () => {
    const res = await promote(admin, other).expect(202);
    expect(res.body.pending).toBe(true);
    expect((await store.findUserById(other.id)).isAdmin).toBeFalsy();
    await request(app).post("/api/admin/console/actions").set(auth(admin)).send({ action: "user.admin_role", targetId: other.id, payload: { role: "super_admin" } }).expect(409);
    await request(app).post(`/api/admin/console/role-requests/${res.body.requestId}/decision`).set(auth(admin)).send({ decision: "approved" }).expect(403);
    expect((await store.findUserById(other.id)).isAdmin).toBeFalsy();
    await request(app).post(`/api/admin/console/role-requests/${res.body.requestId}/decision`).set(auth(admin2)).send({ decision: "approved", note: "ok" }).expect(200);
    const promoted = await store.findUserById(other.id);
    expect(promoted.isAdmin).toBe(true);
    expect(promoted.adminRole).toBe("super_admin");
    await request(app).post(`/api/admin/console/role-requests/${res.body.requestId}/decision`).set(auth(admin2)).send({ decision: "approved" }).expect(409);
    const actions = (await store.listAdminAudit()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["admin_role_request.created", "admin_role_request.approved", "user.admin_role"]));
  });
  it("a rejected request changes nothing; non-super-admins cannot decide; reviewer roles stay single-step", async () => {
    const res = await promote(admin, other).expect(202);
    await request(app).post(`/api/admin/console/role-requests/${res.body.requestId}/decision`).set(auth(finance)).send({ decision: "approved" }).expect(403);
    await request(app).post(`/api/admin/console/role-requests/${res.body.requestId}/decision`).set(auth(admin2)).send({ decision: "rejected" }).expect(200);
    expect((await store.findUserById(other.id)).isAdmin).toBeFalsy();
    await request(app).post("/api/admin/console/actions").set(auth(admin)).send({ action: "user.admin_role", targetId: investor.id, payload: { role: "support" } }).expect(200);
  });
  it("cannot request super-admin rights for yourself", async () => {
    await promote(admin, admin).expect(403);
  });
});

describe("NEW-5 / NEW-6 / F-GRP-11 notifications and disclosure", () => {
  it("publishing a signal notifies members (not the author) and stores the disclosure", async () => {
    const group = await store.createGroup(advisor.id, { name: "Free", description: "d", category: "crypto", isPrivate: false, isPaid: false });
    await store.joinGroup(group.id, investor.id);
    const before = (await store.listNotificationsByUser(investor.id)).length;
    const res = await request(app).post(`/api/advisor/groups/${group.id}/signals`).set(auth(advisor))
      .send({ title: "BTC long", content: "Entry", postType: "signal", signalType: "buy", timeHorizon: "7days", notifyMembers: true, conflictDisclosure: "I hold BTC", tags: [] }).expect(201);
    expect((await store.listNotificationsByUser(investor.id)).length).toBe(before + 1);
    expect((await store.listNotificationsByUser(advisor.id)).some((n) => /BTC long/.test(n.message))).toBe(false);
    expect(res.body.signal.conflictDisclosure).toBe("I hold BTC");
  });
  it("editing a signal keeps the disclosure unless it is changed", async () => {
    const group = await store.createGroup(advisor.id, { name: "Free3", description: "d", category: "crypto", isPrivate: false, isPaid: false });
    const body = { title: "Note", content: "x", postType: "post", tags: [] };
    const { signal } = (await request(app).post(`/api/advisor/groups/${group.id}/signals`).set(auth(advisor)).send({ ...body, conflictDisclosure: "I hold BTC" }).expect(201)).body;
    const edit = (extra) => request(app).put(`/api/advisor/groups/${group.id}/signals/${signal.id}`).set(auth(advisor)).send({ ...body, ...extra }).expect(200);
    expect((await edit({ title: "Renamed" })).body.signal.conflictDisclosure).toBe("I hold BTC");
    expect((await edit({ conflictDisclosure: "I sold my BTC" })).body.signal.conflictDisclosure).toBe("I sold my BTC");
  });
  it("notifyMembers=false sends nothing", async () => {
    const group = await store.createGroup(advisor.id, { name: "Free2", description: "d", category: "crypto", isPrivate: false, isPaid: false });
    await store.joinGroup(group.id, investor.id);
    const before = (await store.listNotificationsByUser(investor.id)).length;
    await request(app).post(`/api/advisor/groups/${group.id}/signals`).set(auth(advisor)).send({ title: "Quiet", content: "x", postType: "post", notifyMembers: false, tags: [] }).expect(201);
    expect((await store.listNotificationsByUser(investor.id)).length).toBe(before);
  });
  it("a new enrolment notifies the advisor once", async () => {
    const t = await store.createTraining(advisor.id, { title: "Course", type: "free", price: 0, capacity: 5, topics: [], targetAudience: [] });
    await request(app).post(`/api/trainings/${t.id}/enroll`).set(auth(investor)).expect(201);
    await request(app).post(`/api/trainings/${t.id}/enroll`).set(auth(investor)).expect(201);
    expect((await store.listNotificationsByUser(advisor.id)).filter((n) => /enrolled/.test(n.message))).toHaveLength(1);
  });
});

describe("NEW-7 profile validation", () => {
  const put = (body) => request(app).put("/api/investor/profile").set(auth(investor)).send({ investorType: "Angel", ...body });
  it("rejects oversized, malformed and inconsistent values", async () => {
    expect((await put({ investmentThesis: "x".repeat(5001) }).expect(400)).body.message).toMatch(/too long/);
    expect((await put({ minInvestment: "-5" }).expect(400)).body.message).toMatch(/valid amount/);
    expect((await put({ maxInvestment: "abc" }).expect(400)).body.message).toMatch(/valid amount/);
    expect((await put({ contactEmail: "not-an-email" }).expect(400)).body.message).toMatch(/email/);
    expect((await put({ website: "ht!tp://bad" }).expect(400)).body.message).toMatch(/web address/);
    expect((await put({ minInvestment: "5000", maxInvestment: "1000" }).expect(400)).body.message).toMatch(/minimum/);
  });
  it("accepts normal values", async () => {
    await put({ minInvestment: "10000", maxInvestment: "$50K", contactEmail: "me@example.com", website: "example.com", investmentThesis: "Seed stage fintech" }).expect(200);
  });
});

describe("F-REG-10 consent at registration", () => {
  const body = (extra = {}) => ({
    fullName: "New Person", email: "new@example.test", password: "Passw0rd!123", phone: "+923001234567", city: "Lahore", country: "Pakistan",
    profiles: { investor: { investorType: "Individual", title: "Engineer", investmentThesis: "Early stage companies" } }, requestedRoles: ["investor"], ...extra,
  });
  it("requires explicit acceptance", async () => {
    const res = await request(app).post("/api/auth/register-profile").send(body()).expect(400);
    expect(JSON.stringify(res.body)).toMatch(/Terms of Use and Privacy Policy/);
    await request(app).post("/api/auth/register-profile").send(body({ acceptedTerms: false })).expect(400);
  });
  it("records the acceptance with version and time, and writes an audit event", async () => {
    await request(app).post("/api/auth/register-profile").send(body({ acceptedTerms: true })).expect(201);
    const user = await store.findUserByEmail("new@example.test");
    const application = await store.getProfileApplication(user.id);
    expect(application.consent).toMatchObject({ termsAccepted: true, privacyAccepted: true, version: config.termsVersion });
    expect(Number.isFinite(Date.parse(application.consent.acceptedAt))).toBe(true);
    expect((await store.listAdminAudit()).some((a) => a.action === "consent.registration" && a.targetId === user.id)).toBe(true);
  });
});

describe("UAT-120 market data never invents a price", () => {
  it("a missing coin is null, not 0, and the failed provider reports unavailable", async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async (url) => ({ ok: true, json: async () => String(url).includes("market_chart") ? { prices: [] } : { bitcoin: { usd: 60000, usd_24h_change: 1.5 } } }));
    vi.stubGlobal("fetch", fetchMock);
    const { createApp: freshApp } = await import("../server/app.js");
    const res = await request(freshApp(createMemoryStore(), { backgroundJobs: false })).get("/api/public/market").expect(200);
    expect(res.body.prices.btc).toBe(60000);
    expect(res.body.prices.eth).toBeNull();
    expect(res.body.prices.sol).toBeNull();
    expect(res.body.stats.find((s) => s.label === "Ethereum")).toMatchObject({ value: "Unavailable", available: false });
    vi.unstubAllGlobals();
  });
  it("an unreachable price provider is reported as unavailable, not as a server error", async () => {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const { createApp: freshApp } = await import("../server/app.js");
    const res = await request(freshApp(createMemoryStore(), { backgroundJobs: false })).get("/api/public/market").expect(502);
    expect(res.body.message).toMatch(/unavailable/);
    vi.unstubAllGlobals();
  });
  it("the market service returns an explicit unavailable state and no sample data", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { marketDataService } = await import("../server/services/marketDataService.js");
    const crypto = await marketDataService.getCryptoPrices(7);
    expect(crypto).toEqual({ data: [], source: "unavailable" });
    expect((await marketDataService.getStockData("AAPL")).source).toBe("unavailable");
    vi.unstubAllGlobals();
  });
});

describe("NEW-11 error monitoring", () => {
  it("posts a redacted alert for a server error and never blocks the response", async () => {
    const sent = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true }; }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    config.errorAlertWebhookUrl = "https://alerts.example.test/hook";
    const { resetErrorAlertThrottle } = await import("../server/services/errorAlerts.js");
    resetErrorAlertThrottle();
    const broken = createMemoryStore();
    broken.listNotificationsByUser = async () => { throw Object.assign(new Error("db exploded: password=hunter2"), { code: "XX000" }); };
    const failing = createApp(broken, { backgroundJobs: false });
    const user = await broken.ensureAdminAccount({ fullName: "A", email: "a@example.test", passwordHash: "x" });
    const res = await request(failing).get("/api/notifications").set(auth(user));
    expect(res.status).toBe(500);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].url).toBe("https://alerts.example.test/hook");
    expect(sent[0].body.route).toBe("GET /api/notifications");
    expect(JSON.stringify(sent[0].body)).not.toMatch(/hunter2|db exploded|mm_token/);
    vi.unstubAllGlobals();
  });
  it("throttles floods and does nothing when unconfigured", async () => {
    const { sendErrorAlert, resetErrorAlertThrottle } = await import("../server/services/errorAlerts.js");
    resetErrorAlertThrottle();
    const fetchImpl = vi.fn(async () => ({ ok: true }));
    expect(await sendErrorAlert({ a: 1 }, { url: "", fetchImpl })).toBe(false);
    for (let i = 0; i < 15; i++) await sendErrorAlert({ a: i }, { url: "https://x.test", fetchImpl, now: 1000 });
    expect(fetchImpl).toHaveBeenCalledTimes(10);
  });
  it("an admin can send a test alert", async () => {
    const { resetErrorAlertThrottle } = await import("../server/services/errorAlerts.js");
    resetErrorAlertThrottle();
    config.errorAlertWebhookUrl = "https://alerts.example.test/hook";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
    const res = await request(app).post("/api/admin/console/alerts/test").set(auth(admin)).expect(200);
    expect(res.body).toEqual({ delivered: true, configured: true });
    vi.unstubAllGlobals();
  });
});

describe("NEW-8 saved startups on the server", () => {
  it("stores, lists and removes per investor, and rejects invalid ids", async () => {
    const id1 = (await member("s1", ["startup"])).id, id2 = (await member("s2", ["startup"])).id;
    await request(app).put("/api/investor/saved-startups").set(auth(investor)).send({ ids: [id1, id2], saved: true }).expect(200);
    await request(app).put("/api/investor/saved-startups").set(auth(investor)).send({ ids: [id1], saved: true }).expect(200);
    expect((await request(app).get("/api/investor/saved-startups").set(auth(investor)).expect(200)).body.startupIds.sort()).toEqual([id1, id2].sort());
    expect((await request(app).get("/api/investor/saved-startups").set(auth(other)).expect(200)).body.startupIds).toEqual([]);
    await request(app).put("/api/investor/saved-startups").set(auth(investor)).send({ ids: [id1], saved: false }).expect(200);
    expect((await request(app).get("/api/investor/saved-startups").set(auth(investor))).body.startupIds).toEqual([id2]);
    await request(app).put("/api/investor/saved-startups").set(auth(investor)).send({ ids: ["nope"], saved: true }).expect(400);
    await request(app).get("/api/investor/saved-startups").set(auth(advisor)).expect(403);
  });
});

describe("UAT-048 private verification storage", () => {
  it("uses a private bucket, stores a reference and signs expiring links on read", async () => {
    const storage = await import("../server/services/privateStorage.js");
    const buckets = new Map([["verification-documents", { public: true }]]);
    const uploaded = [];
    const client = { storage: {
      getBucket: async (name) => ({ data: buckets.get(name) ? { name, ...buckets.get(name) } : null }),
      createBucket: async (name, opts) => { buckets.set(name, opts); return { error: null }; },
      updateBucket: async (name, opts) => { buckets.set(name, { ...buckets.get(name), ...opts }); return { error: null }; },
      from: (bucket) => ({
        upload: async (key) => { uploaded.push(`${bucket}/${key}`); return { error: null }; },
        createSignedUrl: async (key, ttl) => ({ data: { signedUrl: `https://files.example/sign/${bucket}/${key}?token=abc&ttl=${ttl}` }, error: null }),
      }),
    } };
    storage.setStorageClientFactory(async () => client);
    const ref = await storage.uploadPrivate({ buffer: Buffer.from("x"), contentType: "application/pdf", key: "u1/doc.pdf" });
    expect(ref).toBe("private:verification-documents/u1/doc.pdf");
    expect(buckets.get("verification-documents").public).toBe(false);
    const [signed, legacy] = await storage.withSignedDocUrls([{ id: 1, docUrl: ref }, { id: 2, docUrl: "https://x.test/legacy.pdf" }]);
    expect(signed.docUrl).toMatch(/^https:\/\/files\.example\/sign\/verification-documents\/u1\/doc\.pdf\?token=abc&ttl=300$/);
    expect(signed.docUrl).not.toContain("private:");
    expect(legacy.docUrl).toBe("https://x.test/legacy.pdf");
  });
  it("the public upload endpoint refuses documents (images only)", async () => {
    config.supabaseUrl = "";
    const res = await request(app).post("/api/upload").set(auth(investor)).attach("file", Buffer.from("%PDF-1.4"), { filename: "id.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(400);
  });
});

describe("F-PAY-07 CAD currency and Canadian sales tax", () => {
  it("calculates HST, GST and GST+QST by province", () => {
    expect(computeQuote({ subtotal: 50, currency: "CAD", province: "ON" })).toMatchObject({ taxAmount: 6.5, total: 56.5, taxLabel: "HST" });
    expect(computeQuote({ subtotal: 50, currency: "CAD", province: "AB" })).toMatchObject({ taxAmount: 2.5, total: 52.5, taxLabel: "GST" });
    const qc = computeQuote({ subtotal: 50, currency: "CAD", province: "qc" });
    expect(qc.lines.map((l) => [l.name, l.amount])).toEqual([["GST", 2.5], ["QST", 4.99]]);
    expect(qc.total).toBe(57.49);
    expect(computeQuote({ subtotal: 50, currency: "USD" })).toMatchObject({ taxAmount: 0, total: 50, currency: "USD" });
    expect(() => computeQuote({ subtotal: 50, currency: "CAD", province: "" })).toThrow(/province/);
    expect(() => computeQuote({ subtotal: 50, currency: "CAD", province: "ZZ" })).toThrow(/province/);
  });
  it("checkout in CAD needs a province, charges tax and records it", async () => {
    config.paymentCurrency = "CAD";
    const group = await store.createGroup(advisor.id, { name: "Paid", description: "d", category: "crypto", isPrivate: false, isPaid: true, joiningFee: "0", monthlyFee: "50" });
    const send = (body) => request(app).post("/api/payments/checkout").set(auth(investor)).send({ itemType: "group_monthly", itemId: group.id, ...body });
    expect((await send({}).expect(400)).body.message).toMatch(/province/);
    const quote = await request(app).post("/api/payments/quote").set(auth(investor)).send({ itemType: "group_monthly", itemId: group.id, province: "ON" }).expect(200);
    expect(quote.body.quote.total).toBe(56.5);
    // UAT LIVE-04: a joining-fee quote on a monthly-only group says which plan to use.
    const join = await request(app).post("/api/payments/quote").set(auth(investor)).send({ itemType: "group_join", itemId: group.id, province: "ON" }).expect(400);
    expect(join.body.message).toMatch(/billed monthly.*group_monthly/);
    // The browse list tells the website which fee is still owed.
    const due = async () => (await request(app).get("/api/groups/browse").set(auth(investor)).expect(200)).body.groups.find((g) => g.id === group.id).paymentDue;
    expect(await due()).toBe("group_monthly");
    const paid = await send({ province: "ON" }).expect(201);
    expect(paid.body.payment).toMatchObject({ currency: "CAD", amount: 56.5 });
    const [row] = await store.listPaymentsByUser(investor.id);
    expect(row).toMatchObject({ subtotal: 50, taxAmount: 6.5, taxLabel: "HST", taxProvince: "ON" });
    expect(await due()).toBeNull();
    // Tax is not advisor revenue: earnings are based on the pre-tax price.
    expect((await store.getAdvisorBalances(advisor.id))[0]).toMatchObject({ currency: "CAD", balance: 50 });
  });
});

describe("LIVE-04 groups with a joining fee and a monthly fee", () => {
  it("asks for the joining fee, then the monthly plan, and opens signals only after both", async () => {
    config.paymentCurrency = "USD";
    const group = await store.createGroup(advisor.id, { name: "Both", description: "d", category: "crypto", isPrivate: false, isPaid: true, joiningFee: "20", monthlyFee: "50" });
    const signal = await store.createSignal(group.id, advisor.id, { title: "S", content: "c", postType: "signal", signalType: "buy", tags: [] });
    const due = async () => (await request(app).get("/api/groups/browse").set(auth(investor)).expect(200)).body.groups.find((g) => g.id === group.id).paymentDue;
    const pay = (itemType) => request(app).post("/api/payments/checkout").set(auth(investor)).send({ itemType, itemId: group.id }).expect(201);
    const read = () => request(app).get(`/api/signals/${signal.id}/comments`).set(auth(investor));

    expect(await due()).toBe("group_join");
    await pay("group_join");
    expect(await due()).toBe("group_monthly");
    await read().expect(404);
    await pay("group_monthly");
    expect(await due()).toBeNull();
    await read().expect(200);
  });
});

describe("F-PAY-05 recurring subscription periods", () => {
  it("renews within the window, extends from the old end, and access ends when the period lapses", async () => {
    const group = await store.createGroup(advisor.id, { name: "Monthly", description: "d", category: "crypto", isPrivate: false, isPaid: true, joiningFee: "0", monthlyFee: "50" });
    const signal = await store.createSignal(group.id, advisor.id, { title: "S", content: "c", postType: "signal", signalType: "buy", tags: [] });
    const pay = () => request(app).post("/api/payments/checkout").set(auth(investor)).send({ itemType: "group_monthly", itemId: group.id });
    const read = () => request(app).get(`/api/signals/${signal.id}/comments`).set(auth(investor));
    const first = (await pay().expect(201)).body.payment;
    await read().expect(200);
    const day = 86400000;
    expect(Date.parse(first.periodEnd) - Date.now()).toBeGreaterThan(29 * day);
    // Month 2 cannot be bought while the plan has plenty of time left.
    expect((await pay().expect(400)).body.message).toMatch(/active until/);
    // Three days before the period ends the renewal opens and extends from the old end date.
    const closeToEnd = new Date(Date.now() + 3 * day).toISOString();
    await store.finalizeCheckout(first, { periodStart: first.periodStart, periodEnd: closeToEnd, subtotal: 50, advisorNet: 0 });
    const renewed = (await pay().expect(201)).body.payment;
    expect(Date.parse(renewed.periodStart)).toBeGreaterThanOrEqual(Date.parse(closeToEnd) - 1000);
    expect(Date.parse(renewed.periodEnd) - Date.parse(closeToEnd)).toBeGreaterThan(29 * day);
    await read().expect(200);
    // When every period has lapsed, access to the group's content ends.
    const old = new Date(Date.now() - day).toISOString();
    for (const p of await store.listPaymentsByUser(investor.id)) await store.finalizeCheckout(p, { periodStart: old, periodEnd: old, subtotal: 50, advisorNet: 0 });
    await read().expect(404);
    expect(await store.hasActivePayment(investor.id, "group_monthly", group.id)).toBe(false);
    // ...and it can be bought again.
    await pay().expect(201);
    await read().expect(200);
  });
  it("one-off purchases (training, joining fee) never expire", async () => {
    const group = await store.createGroup(advisor.id, { name: "Join", description: "d", category: "crypto", isPrivate: false, isPaid: true, joiningFee: "20", monthlyFee: "0" });
    await request(app).post("/api/payments/checkout").set(auth(investor)).send({ itemType: "group_join", itemId: group.id }).expect(201);
    for (const p of await store.listPaymentsByUser(investor.id)) expect(p.periodEnd ?? null).toBeNull();
    expect(await store.hasActivePayment(investor.id, "group_join", group.id)).toBe(true);
  });
});

describe("F-PAY-10 advisor earnings and payouts", () => {
  async function sale(amountSubtotal, n) {
    const t = await store.createTraining(advisor.id, { title: `C${n}`, type: "paid", price: amountSubtotal, capacity: 10, topics: [], targetAudience: [] });
    await request(app).post("/api/payments/checkout").set(auth(investor)).send({ itemType: "training", itemId: t.id }).expect(201);
  }
  it("credits sales, applies the platform fee, and enforces the minimum and balance", async () => {
    config.platformFeePercent = 10; config.payoutMinimum = 50;
    await sale(100, 1);
    await sale(40, 2);
    const earnings = await request(app).get("/api/payments/earnings").set(auth(advisor)).expect(200);
    expect(earnings.body.balances[0]).toMatchObject({ currency: "USD", balance: 126, earned: 126 });
    const payout = (body) => request(app).post("/api/admin/payouts").set(auth(finance)).send({ advisorId: advisor.id, ...body });
    await request(app).post("/api/admin/payouts").set(auth(investor)).send({ advisorId: advisor.id }).expect(403);
    expect((await payout({ amount: 20 }).expect(400)).body.message).toMatch(/minimum/);
    expect((await payout({ amount: 500 }).expect(400)).body.message).toMatch(/more than/);
    const created = (await payout({ amount: 100 }).expect(201)).body.payout;
    expect((await store.getAdvisorBalances(advisor.id))[0].balance).toBe(26);
    expect((await payout({ amount: 100 }).expect(400)).body.message).toMatch(/more than/); // cannot spend it twice
    await request(app).post(`/api/admin/payouts/${created.id}/settle`).set(auth(finance)).send({ status: "paid", reference: "ETRANSFER-1" }).expect(200);
    await request(app).post(`/api/admin/payouts/${created.id}/settle`).set(auth(finance)).send({ status: "cancelled" }).expect(409);
    const final = (await request(app).get("/api/payments/earnings").set(auth(advisor))).body;
    expect(final.balances[0]).toMatchObject({ balance: 26, paidOut: 100 });
    expect(final.payouts[0]).toMatchObject({ status: "paid", reference: "ETRANSFER-1" });
    const actions = (await store.listAdminAudit()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["payout.created", "payout.paid"]));
  });
  it("a cancelled payout returns the money to the balance", async () => {
    config.platformFeePercent = 0; config.payoutMinimum = 10;
    await sale(80, 1);
    const created = (await request(app).post("/api/admin/payouts").set(auth(finance)).send({ advisorId: advisor.id }).expect(201)).body.payout;
    expect((await store.getAdvisorBalances(advisor.id))[0].balance).toBe(0);
    await request(app).post(`/api/admin/payouts/${created.id}/settle`).set(auth(finance)).send({ status: "cancelled" }).expect(200);
    expect((await store.getAdvisorBalances(advisor.id))[0].balance).toBe(80);
  });
  it("balances list shows who can be paid", async () => {
    config.platformFeePercent = 0; config.payoutMinimum = 50;
    await sale(80, 1);
    const res = await request(app).get("/api/admin/payouts/balances").set(auth(finance)).expect(200);
    expect(res.body.balances[0]).toMatchObject({ advisorId: advisor.id, balance: 80, payable: true });
    await request(app).get("/api/admin/payouts/balances").set(auth(investor)).expect(403);
  });
});
