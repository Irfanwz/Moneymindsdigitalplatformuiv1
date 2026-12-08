import { MongoClient, GridFSBucket } from "mongodb";
import { createMemoryStore } from "./memoryStore.js";

const ARRAY_COLLECTIONS = [
  ["users", "users"],
  ["startupProfiles", "startup_profiles"],
  ["investorProfiles", "investor_profiles"],
  ["advisorProfiles", "advisor_profiles"],
  ["advisorGroups", "advisor_groups"],
  ["advisorGroupMembers", "advisor_group_members"],
  ["advisorSignals", "advisor_signals"],
  ["trainings", "trainings"],
  ["trainingEnrollments", "training_enrollments"],
  ["passwordResetTokens", "password_reset_tokens"],
  ["signalComments", "signal_comments"],
  ["signalReactions", "signal_reactions"],
  ["notifications", "notifications"],
  ["connections", "connections"],
  ["payments", "payments"],
  ["twoFASecrets", "twofa_secrets"],
  ["verifications", "verifications"],
  ["profileVerifications", "profile_verifications"],
  ["credibilityHistory", "credibility_history"],
  ["ledger", "billing_ledger"],
  ["payouts", "payouts"],
  ["audits", "admin_audit"],
  ["reviews", "admin_reviews"],
  ["moderation", "content_moderation"],
  ["roleRequests", "admin_role_requests"],
];

const MAP_COLLECTIONS = [
  ["emailLoginOtps", "email_login_otps"],
  ["savedStartups", "saved_startups"],
  ["applications", "profile_applications"],
  ["agentRuns", "agent_runs"],
  ["agentFollows", "agent_follows"],
];

const READ_ONLY_METHODS = new Set([
  "findUserByEmail",
  "findUserById",
  "listUsers",
  "findStartupProfileByUserId",
  "findInvestorProfileByUserId",
  "findAdvisorProfileByUserId",
  "listAdvisorIds",
  "searchStartups",
  "searchAdvisors",
  "listGroupsByAdvisor",
  "findGroupById",
  "listPublicGroups",
  "listGroupMembers",
  "listUserMemberships",
  "listSignalsByGroup",
  "listSignalsByAdvisor",
  "listAllSignals",
  "findSignalById",
  "listSignalsDueForCheck",
  "listCommentsBySignal",
  "findCommentById",
  "listReactionsBySignal",
  "listTrainings",
  "listTrainingsByAdvisor",
  "findTrainingById",
  "listEnrollmentsByTraining",
  "listEnrollmentsByUser",
  "findPasswordResetToken",
  "listNotificationsByUser",
  "listConnectionsByUser",
  "findConnectionById",
  "listPaymentsByUser",
  "findPaymentById",
  "hasActivePayment",
  "listSavedStartups",
  "getTwoFASecret",
  "findVerification",
  "listVerifications",
  "listVerificationStatuses",
  "getVerificationSummary",
  "getProfileVerification",
  "listProfileVerifications",
  "getCredibilityHistory",
  "getProfileApplication",
  "downloadApplicationDocument",
  "getAgentRun",
  "listAgentRuns",
  "listAgentFollows",
  "checkAgentSchema",
  "getSubscriptionStatus",
  "getAdvisorBalances",
  "listAdvisorBalances",
  "listLedger",
  "listPayouts",
  "getAdminSettings",
  "listAdminReviews",
  "listAdminContent",
  "listAdminPayments",
  "listAdminAudit",
  "listContentModeration",
  "listAdminRoleRequests",
]);

function keyForItem(item, index) {
  if (item && typeof item.id === "string" && item.id) return item.id;
  if (item && typeof item.userId === "string" && item.userId) {
    return item.groupId ? `${item.userId}:${item.groupId}` : item.userId;
  }
  if (item && typeof item.entityId === "string" && item.entityId) return item.entityId;
  return `row_${index}`;
}

export function createMongoStore({ mongoUri, mongoDbName = "moneyminds" }) {
  const shared = {
    users: [],
    startupProfiles: [],
    investorProfiles: [],
    advisorProfiles: [],
    advisorGroups: [],
    advisorGroupMembers: [],
    advisorSignals: [],
    trainings: [],
    trainingEnrollments: [],
    passwordResetTokens: [],
    emailLoginOtps: new Map(),
    signalComments: [],
    signalReactions: [],
    notifications: [],
    connections: [],
    payments: [],
    savedStartups: new Map(),
    twoFASecrets: [],
    verifications: [],
    profileVerifications: [],
    credibilityHistory: [],
    applications: new Map(),
    agentRuns: new Map(),
    agentFollows: new Map(),
    ledger: [],
    payouts: [],
    adminSettings: {
      registrationOpen: true,
      maintenanceMode: false,
      requireBackgroundCheck: true,
    },
    audits: [],
    reviews: [],
    moderation: [],
    roleRequests: [],
  };

  const mem = createMemoryStore(shared);
  let client = null;
  let db = null;
  let loadPromise = null;
  let lastLoadedAt = 0;
  let writeChain = Promise.resolve();
  const lastSnapshots = new Map();

  async function hydrateAll() {
    // Hydrate array collections
    await Promise.all(
      ARRAY_COLLECTIONS.map(async ([stateKey, colName]) => {
        const docs = await db
          .collection(colName)
          .find({}, { projection: { _id: 0, _docKey: 0 } })
          .toArray();
        shared[stateKey].splice(0, shared[stateKey].length, ...docs);
        lastSnapshots.set(stateKey, JSON.stringify(shared[stateKey]));
      }),
    );

    // Hydrate Map collections
    await Promise.all(
      MAP_COLLECTIONS.map(async ([stateKey, colName]) => {
        const docs = await db
          .collection(colName)
          .find({}, { projection: { _id: 0 } })
          .toArray();
        shared[stateKey].clear();
        for (const d of docs) {
          if (d.key !== undefined) shared[stateKey].set(d.key, d.value);
        }
        lastSnapshots.set(stateKey, JSON.stringify([...shared[stateKey].entries()]));
      }),
    );

    // Hydrate singleton adminSettings
    const settingsDoc = await db
      .collection("admin_settings")
      .findOne({ _docKey: "singleton" }, { projection: { _id: 0, _docKey: 0 } });
    if (settingsDoc) {
      Object.keys(shared.adminSettings).forEach((k) => delete shared.adminSettings[k]);
      Object.assign(shared.adminSettings, settingsDoc);
    }
    lastSnapshots.set("adminSettings", JSON.stringify(shared.adminSettings));
    lastLoadedAt = Date.now();
  }

  async function ensureLoaded({ refreshIfStale = false } = {}) {
    if (!loadPromise) {
      loadPromise = (async () => {
        client = new MongoClient(mongoUri, {
          maxPoolSize: 10,
          serverSelectionTimeoutMS: 10000,
        });
        await client.connect();
        db = client.db(mongoDbName);
        await hydrateAll();

        // Best-effort indexes
        await Promise.all([
          db.collection("users").createIndex({ email: 1 }).catch(() => {}),
          db.collection("users").createIndex({ id: 1 }).catch(() => {}),
          db.collection("startup_profiles").createIndex({ userId: 1 }).catch(() => {}),
          db.collection("investor_profiles").createIndex({ userId: 1 }).catch(() => {}),
          db.collection("advisor_profiles").createIndex({ userId: 1 }).catch(() => {}),
        ]);
      })().catch((err) => {
        loadPromise = null;
        throw err;
      });
    }
    await loadPromise;
    if (refreshIfStale && Date.now() - lastLoadedAt > 5000) {
      await writeChain;
      await hydrateAll();
    }
  }

  async function syncDirtyCollections() {
    if (!db) return;
    const ops = [];

    for (const [stateKey, colName] of ARRAY_COLLECTIONS) {
      const currentJson = JSON.stringify(shared[stateKey]);
      if (lastSnapshots.get(stateKey) === currentJson) continue;
      lastSnapshots.set(stateKey, currentJson);
      const items = shared[stateKey];
      ops.push(
        (async () => {
          const col = db.collection(colName);
          if (items.length === 0) {
            await col.deleteMany({});
            return;
          }
          const keys = [];
          const bulk = items.map((item, idx) => {
            const k = keyForItem(item, idx);
            keys.push(k);
            return {
              replaceOne: {
                filter: { _docKey: k },
                replacement: { ...item, _docKey: k },
                upsert: true,
              },
            };
          });
          await col.bulkWrite(bulk, { ordered: false });
          await col.deleteMany({ _docKey: { $nin: keys } });
        })(),
      );
    }

    for (const [stateKey, colName] of MAP_COLLECTIONS) {
      const entries = [...shared[stateKey].entries()];
      const currentJson = JSON.stringify(entries);
      if (lastSnapshots.get(stateKey) === currentJson) continue;
      lastSnapshots.set(stateKey, currentJson);
      ops.push(
        (async () => {
          const col = db.collection(colName);
          if (entries.length === 0) {
            await col.deleteMany({});
            return;
          }
          const keys = entries.map(([k]) => String(k));
          const bulk = entries.map(([k, value]) => ({
            replaceOne: {
              filter: { key: k },
              replacement: { key: k, value },
              upsert: true,
            },
          }));
          await col.bulkWrite(bulk, { ordered: false });
          await col.deleteMany({ key: { $nin: keys } });
        })(),
      );
    }

    const settingsJson = JSON.stringify(shared.adminSettings);
    if (lastSnapshots.get("adminSettings") !== settingsJson) {
      lastSnapshots.set("adminSettings", settingsJson);
      ops.push(
        db.collection("admin_settings").replaceOne(
          { _docKey: "singleton" },
          { ...shared.adminSettings, _docKey: "singleton" },
          { upsert: true },
        ),
      );
    }

    if (ops.length > 0) await Promise.all(ops);
  }

  function scheduleSync() {
    writeChain = writeChain.then(() => syncDirtyCollections()).catch((err) => {
      console.error("[MongoStore] Sync error:", err?.message || err);
    });
    return writeChain;
  }

  const wrapped = {
    mode: "mongodb",
    async health() {
      await ensureLoaded();
      await db.command({ ping: 1 });
      return {
        mode: "mongodb",
        database: db.databaseName,
        userCount: shared.users.length,
      };
    },
    async getDb() {
      await ensureLoaded();
      return db;
    },
    async getGridFSBucket(bucketName = "uploads") {
      await ensureLoaded();
      return new GridFSBucket(db, { bucketName });
    },
    async close() {
      await writeChain;
      if (client) await client.close();
      client = null;
      db = null;
      loadPromise = null;
    },
  };

  for (const [name, fn] of Object.entries(mem)) {
    if (name === "mode" || name === "health" || typeof fn !== "function") continue;
    if (READ_ONLY_METHODS.has(name)) {
      wrapped[name] = async (...args) => {
        await ensureLoaded({ refreshIfStale: true });
        return fn(...args);
      };
    } else {
      wrapped[name] = async (...args) => {
        await ensureLoaded();
        const result = await fn(...args);
        await scheduleSync();
        return result;
      };
    }
  }

  return wrapped;
}
