import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../server/app.js";
import { createToken, hashPassword } from "../server/auth.js";
import { productionConfigurationErrors } from "../server/bootstrapPolicy.js";
import { applyMigrations, loadMigrations } from "../server/migrations/runner.js";
import { createMemoryStore } from "../server/store/memoryStore.js";

describe("go-live hardening", () => {
  it("leaves no public table readable by anon after a fresh database setup", async () => {
    const db = new PGlite();
    try {
      await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS");
      // PGlite has gen_random_uuid built in and no pgcrypto extension.
      const schema = await readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8");
      await db.exec(schema.replace(/create extension[^;]+;/i, ""));
      const client = { query: async (sql, params) => params ? db.query(sql, params) : (await db.exec(sql)).at(-1) };
      await applyMigrations(client, await loadMigrations(), { info() {} });
      const open = await db.query(`SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
        AND (NOT relrowsecurity OR has_table_privilege('anon', oid, 'SELECT'))`);
      expect(open.rows.map((row) => row.relname)).toEqual([]);
      expect((await db.query("SELECT has_table_privilege('service_role','platform_users','UPDATE') AS ok")).rows[0].ok).toBe(true);
    } finally {
      await db.close();
    }
  }, 90_000);

  it("ends existing sessions when the password changes", async () => {
    const store = createMemoryStore();
    const admin = await store.ensureAdminAccount({ fullName: "Admin", email: "a@example.test", passwordHash: await hashPassword("FirstPass123!") });
    const app = createApp(store, { backgroundJobs: false });
    const old = { Authorization: `Bearer ${createToken(admin)}` };
    await request(app).get("/api/auth/me").set(old).expect(200);
    await store.updateUserPassword(admin.id, await hashPassword("SecondPass123!"));
    await request(app).get("/api/auth/me").set(old).expect(401);
    await request(app).get("/api/auth/me").set({ Authorization: `Bearer ${createToken(await store.findUserById(admin.id))}` }).expect(200);
  });

  it("refuses an approval sent without the compliance checks", async () => {
    const store = createMemoryStore();
    const admin = await store.ensureAdminAccount({ fullName: "Admin", email: "a@example.test", passwordHash: await hashPassword("FirstPass123!") });
    const applicant = await store.createUserProfile({ fullName: "Applicant", email: "p@example.test", passwordHash: "x", requestedRoles: ["startup"] });
    await store.adminMutate(admin.id, "settings.update", "platform", { registrationOpen: true, maintenanceMode: false, requireBackgroundCheck: false });
    const app = createApp(store, { backgroundJobs: false });
    const approve = (extra) => request(app).patch(`/api/admin/users/${applicant.id}/approval`)
      .set({ Authorization: `Bearer ${createToken(admin)}` }).send({ status: "approved", approvedRoles: ["startup"], ...extra });
    const checks = { identity: true, regulatory: true, trackRecord: true };
    await approve({}).expect(400);
    await approve({ complianceChecks: { ...checks, regulatory: false }, adminNotes: "Checked the company registry." }).expect(400);
    // No background check on file: a stamp alone is not a reviewer note.
    await approve({ complianceChecks: checks, adminNotes: "[COMPLIANCE AUDIT PASSED: all]" }).expect(400);
    expect((await store.findUserById(applicant.id)).status).toBe("pending");
    await approve({ complianceChecks: checks, adminNotes: "Checked the company registry." }).expect(200);
    // Roles the applicant never asked for are refused, even on an account that is already approved.
    await approve({ approvedRoles: ["startup", "investor"] }).expect(400);
    expect((await store.findUserById(applicant.id)).approvedRoles).toEqual(["startup"]);
  });

  it("refuses to start production with placeholder secrets or undeliverable sign-in codes", () => {
    const valid = { nodeEnv: "production", supabaseUrl: "u", supabaseServiceRoleKey: "k", jwtSecret: "x".repeat(40), adminPassword: "A-long-password-1", twoFactorEnabled: true, adminTwoFactorRequired: true, emailOtpEnabled: true, sendgridApiKey: "SG.key" };
    expect(productionConfigurationErrors(valid)).toEqual([]);
    expect(productionConfigurationErrors({ ...valid, emailOtpEnabled: false, sendgridApiKey: "" })).toEqual([]);
    expect(productionConfigurationErrors({ ...valid, sendgridApiKey: "" }).join()).toMatch(/SENDGRID_API_KEY/);
    expect(productionConfigurationErrors({ ...valid, jwtSecret: "CHANGE_ME_to_a_random_string_at_least_32_chars", adminPassword: "CHANGE_ME_strong_password" })).toHaveLength(2);
  });

  it("allows uploaded photos and media through the content security policy", async () => {
    const response = await request(createApp(createMemoryStore(), { backgroundJobs: false })).get("/api/health").expect(200);
    const policy = response.headers["content-security-policy"];
    expect(policy).toMatch(/img-src 'self' data: blob: https:/);
    expect(policy).toMatch(/media-src 'self' blob: https:/);
    expect(policy).toMatch(/script-src 'self'(;|$)/);
  });
});
