#!/usr/bin/env node
/**
 * Mark the seed accounts (@moneyminds-seed.local) as demo accounts.
 * They keep working for sign-in, but the public site no longer shows them
 * (see server/demoAccounts.js).
 *
 *   node scripts/mark-demo-accounts.mjs                       # dry run: counts only, changes nothing
 *   node scripts/mark-demo-accounts.mjs --execute --backup-dir ../db-backups --confirm-app-stopped
 *
 * What --execute changes, for demo accounts only:
 *   users                         isDemo: true
 *   advisor/startup profiles      isPublic: false, isVerified: false, verifiedAt: null
 *   investor profiles             isVerified: false, verifiedAt: null
 *   advisor signals               a prediction result that was never checked (no check date) is cleared
 * Nothing is deleted, and real accounts are never matched.
 *
 * Safety: the API keeps the data in memory and writes it back, so stop it first
 * (--confirm-app-stopped). Every record to be changed is written to --backup-dir first.
 * Uses MONGODB_URI and MONGODB_DB (default "moneyminds") from the environment or .env.
 */
import dotenv from "dotenv";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MongoClient } from "mongodb";

dotenv.config({ quiet: true });

const args = process.argv.slice(2);
const execute = args.includes("--execute");
const backupDir = args.includes("--backup-dir") ? args[args.indexOf("--backup-dir") + 1] : undefined;
if (execute && (!backupDir || !args.includes("--confirm-app-stopped"))) {
  console.error("--execute needs --backup-dir <folder> and --confirm-app-stopped (stop the API first).");
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error("Missing MONGODB_URI.");
  process.exit(1);
}

const DEMO_EMAIL = /@moneyminds-seed\.local$/i;
const dbName = process.env.MONGODB_DB || "moneyminds";
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db(dbName);

try {
  const users = await db.collection("users").find({ email: DEMO_EMAIL }).toArray();
  const ids = users.map((u) => u.id);
  const plan = [
    ["users", { id: { $in: ids } }, { isDemo: true }],
    ["advisor_profiles", { userId: { $in: ids } }, { isPublic: false, isVerified: false, verifiedAt: null }],
    ["startup_profiles", { userId: { $in: ids } }, { isPublic: false, isVerified: false, verifiedAt: null }],
    ["investor_profiles", { userId: { $in: ids } }, { isVerified: false, verifiedAt: null }],
    [
      "advisor_signals",
      { advisorId: { $in: ids }, predictionResult: { $in: ["correct", "partial", "incorrect"] }, predictionCheckedAt: { $in: [null, undefined] } },
      { predictionResult: null, predictionAccuracy: null },
    ],
  ];

  console.log(`Database "${dbName}": ${users.length} demo accounts found (${execute ? "EXECUTE" : "dry run"}).`);
  const backup = {};
  for (const [name, filter, set] of plan) {
    const docs = await db.collection(name).find(filter).toArray();
    backup[name] = docs;
    console.log(`  ${name.padEnd(18)} ${String(docs.length).padStart(4)} record(s) -> ${JSON.stringify(set)}`);
  }

  if (execute) {
    mkdirSync(backupDir, { recursive: true });
    const file = join(backupDir, `mark-demo-accounts-${dbName}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify(backup), { mode: 0o600 });
    console.log(`Backup written: ${file}`);
    for (const [name, filter, set] of plan) {
      const result = await db.collection(name).updateMany(filter, { $set: set });
      console.log(`  ${name.padEnd(18)} updated ${result.modifiedCount}`);
    }
  } else {
    console.log("Dry run only. Nothing was changed.");
  }
} finally {
  await client.close();
}
