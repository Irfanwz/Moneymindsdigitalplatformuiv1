#!/usr/bin/env node
/**
 * Remove demo/seed data (scripts/seed-mongo-ecosystem.mjs) from a MongoDB database.
 *
 *   node scripts/purge-seed-data.mjs                         # dry run: counts only, changes nothing
 *   node scripts/purge-seed-data.mjs --execute --backup-dir ./purge-backup --confirm-app-stopped
 *
 * Safety:
 *  - Dry run is the default. Nothing is written unless --execute is given.
 *  - --execute needs --backup-dir: every document to be deleted is written there as JSON first.
 *  - --confirm-app-stopped is required. The API keeps a copy of the data in memory and rewrites
 *    Mongo from it, so a running server would put the seed rows straight back. Stop it, purge, start it.
 *  - Real users and their data are never matched: a record is seed data only if its own id matches the
 *    seed id pattern, or it belongs to a seed user (seed e-mail domain or seed id pattern).
 *  - Audit entries written by real administrators are kept (reported, not deleted) so the real audit
 *    trail stays intact.
 */
import dotenv from "dotenv";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MongoClient } from "mongodb";

dotenv.config();

const args = new Set(process.argv.slice(2));
const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const execute = args.has("--execute");
const backupDir = argValue("--backup-dir");

const SEED_EMAIL = /@moneyminds-seed\.local$/i;
// ids produced by seedUuid() in seed-mongo-ecosystem.mjs, plus the legacy "seed-" ids
const SEED_ID = /^(?:[0-9a-f]{8}-0000-4000-8000-\d{12}|seed-.*)$/i;

const ARRAY_COLLECTIONS = [
  "users", "startup_profiles", "investor_profiles", "advisor_profiles", "advisor_groups",
  "advisor_group_members", "advisor_signals", "trainings", "training_enrollments",
  "password_reset_tokens", "signal_comments", "signal_reactions", "notifications", "connections",
  "payments", "twofa_secrets", "verifications", "profile_verifications", "credibility_history",
  "billing_ledger", "payouts", "admin_audit", "admin_reviews", "content_moderation",
];
const MAP_COLLECTIONS = ["email_login_otps", "saved_startups", "profile_applications", "agent_runs", "agent_follows"];
const OWNER_FIELDS = ["id", "_docKey", "userId", "advisorId", "investorId", "startupId", "actorId", "targetId", "ownerId", "fromUserId", "toUserId", "requesterId", "recipientId", "assignedTo"];

if (execute && (!backupDir || !args.has("--confirm-app-stopped"))) {
  console.error("--execute needs --backup-dir <folder> and --confirm-app-stopped (stop the API first).");
  process.exit(2);
}
if (!process.env.MONGODB_URI) {
  console.error("Missing MONGODB_URI in environment.");
  process.exit(2);
}

const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
await client.connect();
const db = client.db(process.env.MONGODB_DB || "moneyminds");
console.log(`${execute ? "EXECUTE" : "DRY RUN"} on database "${db.databaseName}"\n`);

// 1. Seed users
const users = await db.collection("users").find({}, { projection: { _id: 0, id: 1, _docKey: 1, email: 1, isAdmin: 1 } }).toArray();
const seedUsers = users.filter((u) => SEED_EMAIL.test(u.email || "") || SEED_ID.test(u.id || "") || SEED_ID.test(u._docKey || ""));
if (seedUsers.some((u) => u.isAdmin)) {
  console.error("A seed-looking account is an administrator. Refusing to continue; review it manually.");
  process.exit(3);
}
const seedIds = new Set(seedUsers.flatMap((u) => [u.id, u._docKey]).filter(Boolean));
const realAdminIds = new Set(users.filter((u) => u.isAdmin && !seedIds.has(u.id)).map((u) => u.id));
console.log(`Seed users found: ${seedUsers.length} of ${users.length} total\n`);

const isSeedValue = (v) => typeof v === "string" && (seedIds.has(v) || SEED_ID.test(v));
const ownedBySeed = (doc) => OWNER_FIELDS.some((f) => isSeedValue(doc[f]));

const plan = [];
for (const name of ARRAY_COLLECTIONS) {
  const docs = await db.collection(name).find({}).toArray();
  let victims = docs.filter(ownedBySeed);
  let kept = 0;
  if (name === "admin_audit") {
    // Keep entries made by real administrators, even when they concern a seed user.
    const own = (d) => isSeedValue(d._docKey) || isSeedValue(d.id) || isSeedValue(d.actorId);
    const keep = victims.filter((d) => !own(d) || realAdminIds.has(d.actorId));
    kept = keep.length;
    victims = victims.filter((d) => own(d) && !realAdminIds.has(d.actorId));
  }
  plan.push({ name, key: "_id", victims, total: docs.length, kept });
}
for (const name of MAP_COLLECTIONS) {
  const docs = await db.collection(name).find({}).toArray();
  const victims = docs.filter((d) => isSeedValue(d.key) || ownedBySeed(d.value || {}));
  plan.push({ name, key: "_id", victims, total: docs.length, kept: 0 });
}

for (const p of plan) {
  if (p.victims.length || p.kept)
    console.log(`${p.name.padEnd(24)} delete ${String(p.victims.length).padStart(5)} of ${String(p.total).padStart(5)}${p.kept ? `   (keeping ${p.kept} real-admin audit entries)` : ""}`);
}
const totalVictims = plan.reduce((n, p) => n + p.victims.length, 0);
console.log(`\nTotal documents to delete: ${totalVictims}`);

if (!execute) {
  console.log("\nDry run only. Nothing was changed.");
  await client.close();
  process.exit(0);
}

mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backup = Object.fromEntries(plan.filter((p) => p.victims.length).map((p) => [p.name, p.victims]));
const file = join(backupDir, `seed-purge-backup-${stamp}.json`);
writeFileSync(file, JSON.stringify(backup, null, 1));
console.log(`\nBackup written: ${file}`);

for (const p of plan) {
  if (!p.victims.length) continue;
  const res = await db.collection(p.name).deleteMany({ _id: { $in: p.victims.map((d) => d._id) } });
  console.log(`deleted ${res.deletedCount} from ${p.name}`);
}
console.log("\nDone. Start the API again and re-check the home page, admin payments and AI token report.");
await client.close();
