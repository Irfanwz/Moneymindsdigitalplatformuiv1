import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { MongoClient } from "mongodb";

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const mongoUri = process.env.MONGODB_URI;
const mongoDbName = process.env.MONGODB_DB || "moneyminds";

if (!supabaseUrl || !supabaseKey) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.");
  process.exit(1);
}
if (!mongoUri) {
  console.error("Missing MONGODB_URI in environment.");
  process.exit(1);
}

const camel = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [
      k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
      v,
    ]),
  );

function keyForItem(item, index) {
  if (item && typeof item.id === "string" && item.id) return item.id;
  if (item && typeof item.userId === "string" && item.userId) {
    return item.groupId ? `${item.userId}:${item.groupId}` : item.userId;
  }
  if (item && typeof item.entityId === "string" && item.entityId) return item.entityId;
  return `row_${index}`;
}

async function fetchAll(supabase, table) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .range(offset, offset + 499);
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code) || /does not exist/i.test(error.message || "")) {
        return null; // table does not exist in this project
      }
      throw new Error(`Failed reading ${table}: ${error.message}`);
    }
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 500) break;
  }
  return rows;
}

const TABLE_TO_COLLECTION = [
  ["platform_users", "users"],
  ["startup_profiles", "startup_profiles"],
  ["investor_profiles", "investor_profiles"],
  ["advisor_profiles", "advisor_profiles"],
  ["advisor_groups", "advisor_groups"],
  ["advisor_group_members", "advisor_group_members"],
  ["advisor_signals", "advisor_signals"],
  ["trainings", "trainings"],
  ["training_enrollments", "training_enrollments"],
  ["password_reset_tokens", "password_reset_tokens"],
  ["signal_comments", "signal_comments"],
  ["signal_reactions", "signal_reactions"],
  ["notifications", "notifications"],
  ["connections", "connections"],
  ["payments", "payments"],
  ["two_fa_secrets", "twofa_secrets"],
  ["ai_verifications", "verifications"],
  ["profile_verifications", "profile_verifications"],
  ["credibility_scores_history", "credibility_history"],
  ["advisor_ledger", "billing_ledger"],
  ["advisor_payouts", "payouts"],
  ["admin_audit_log", "admin_audit"],
  ["admin_reviews", "admin_reviews"],
  ["content_moderation", "content_moderation"],
  ["admin_role_requests", "admin_role_requests"],
];

async function run() {
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await mongo.connect();
  const db = mongo.db(mongoDbName);

  console.log(`Migrating Supabase (${supabaseUrl}) -> MongoDB (${mongoDbName})...\n`);

  for (const [sbTable, mongoCol] of TABLE_TO_COLLECTION) {
    const raw = await fetchAll(supabase, sbTable);
    if (raw === null) {
      console.log(`- ${sbTable}: skipped (table not found)`);
      continue;
    }
    if (raw.length === 0) {
      console.log(`- ${sbTable} -> ${mongoCol}: 0 rows`);
      continue;
    }
    const items = raw.map(camel);
    const bulk = items.map((item, idx) => {
      const k = keyForItem(item, idx);
      return {
        replaceOne: {
          filter: { _docKey: k },
          replacement: { ...item, _docKey: k },
          upsert: true,
        },
      };
    });
    await db.collection(mongoCol).bulkWrite(bulk, { ordered: false });
    console.log(`- ${sbTable} -> ${mongoCol}: ${items.length} rows migrated`);
  }

  // Saved startups (Map<userId, startupId[]>)
  const savedRows = await fetchAll(supabase, "saved_startups");
  if (savedRows && savedRows.length > 0) {
    const grouped = new Map();
    for (const r of savedRows) {
      const uid = r.investor_id || r.user_id;
      const sid = r.startup_id;
      if (!uid || !sid) continue;
      if (!grouped.has(uid)) grouped.set(uid, []);
      grouped.get(uid).push(sid);
    }
    const bulk = [...grouped.entries()].map(([key, value]) => ({
      replaceOne: { filter: { key }, replacement: { key, value }, upsert: true },
    }));
    if (bulk.length) await db.collection("saved_startups").bulkWrite(bulk, { ordered: false });
    console.log(`- saved_startups: ${bulk.length} investor lists migrated`);
  }

  // Agent runs (Map<id, run>)
  const runRows = await fetchAll(supabase, "agent_runs");
  if (runRows && runRows.length > 0) {
    const bulk = runRows.map(camel).map((run) => ({
      replaceOne: { filter: { key: run.id }, replacement: { key: run.id, value: run }, upsert: true },
    }));
    await db.collection("agent_runs").bulkWrite(bulk, { ordered: false });
    console.log(`- agent_runs: ${bulk.length} runs migrated`);
  }

  // Agent follows (Map<userId, agentKey[]>)
  const followRows = await fetchAll(supabase, "agent_follows");
  if (followRows && followRows.length > 0) {
    const grouped = new Map();
    for (const r of followRows) {
      if (!r.user_id || !r.agent_key) continue;
      if (!grouped.has(r.user_id)) grouped.set(r.user_id, []);
      grouped.get(r.user_id).push(r.agent_key);
    }
    const bulk = [...grouped.entries()].map(([key, value]) => ({
      replaceOne: { filter: { key }, replacement: { key, value }, upsert: true },
    }));
    if (bulk.length) await db.collection("agent_follows").bulkWrite(bulk, { ordered: false });
    console.log(`- agent_follows: ${bulk.length} user follow lists migrated`);
  }

  // Admin settings singleton
  const settingsRows = await fetchAll(supabase, "admin_settings");
  if (settingsRows && settingsRows.length > 0) {
    const s = camel(settingsRows[0]);
    await db.collection("admin_settings").replaceOne(
      { _docKey: "singleton" },
      { ...s, _docKey: "singleton" },
      { upsert: true },
    );
    console.log(`- admin_settings: migrated`);
  }

  await mongo.close();
  console.log("\nMigration complete.");
}

run().catch((err) => {
  console.error("Migration failed:", err.message || err);
  process.exit(1);
});
