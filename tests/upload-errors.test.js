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

let app, member;
const auth = (u) => ({ Cookie: `mm_token=${createToken(u)}` });

beforeEach(async () => {
  config.emailOtpEnabled = false;
  config.adminTwoFactorRequired = false;
  const store = createMemoryStore();
  member = await store.createUserProfile({ fullName: "Member", email: "m@example.test", passwordHash: await hashPassword("Fixture123!"), requestedRoles: ["investor"] });
  await store.updateApproval(member.id, { status: "approved", approvedRoles: ["investor"] });
  member = await store.findUserById(member.id);
  app = createApp(store, { backgroundJobs: false });
});

describe("unsafe uploads get a clear 400, not a server error", () => {
  const send = (name, type, size = 20) =>
    request(app).post("/api/verify/upload").set(auth(member))
      .field("docType", "certificate").field("claimToVerify", "Chartered financial analyst")
      .attach("document", Buffer.alloc(size, "a"), { filename: name, contentType: type });

  it("refuses an HTML file", async () => {
    const res = await send("qa-test.html", "text/html").expect(400);
    expect(res.body.message).toMatch(/PDF, JPG, PNG, or WebP/);
  });
  it("refuses an executable", async () => {
    await send("qa-test.exe", "application/x-msdownload").expect(400);
  });
  it("refuses a file over the size limit with a plain message", async () => {
    const res = await send("big.png", "image/png", 11 * 1024 * 1024).expect(413);
    expect(res.body.message).toMatch(/too large/i);
  });
});
