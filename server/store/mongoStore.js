import { MongoClient, GridFSBucket } from "mongodb";
import { createMemoryStore } from "./memoryStore.js";
import { createMongoAiConfigClient } from "./mongoAiConfig.js";
import { setAiConfigClient } from "../services/aiConfigStore.js";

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
  ["messages", "messages"],
  ["sessions", "advisory_sessions"],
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
  "listMessages",
  "listMessagesForUser",
  "findSession",
  "listSessionsForUser",
  "listSessionsForAdvisor",
  "exportUserData",
  "accountDeletionBlockers",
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
    messages: [],
    sessions: [],
  };

  const mem = createMemoryStore(shared);
  let client = null;
  let db = null;
  let loadPromise = null;
  let lastLoadedAt = 0;
  let writeChain = Promise.resolve();
  const lastSnapshots = new Map();
  // Counts store writes (start and finish). If it moves while we read from MongoDB, the data we
  // read may already be out of date, so it must not replace the in-memory state.
  let writeEpoch = 0;

  async function hydrateAll() {
    const epochAtStart = writeEpoch;
    // Fetch everything first without touching the in-memory state. Reading from Atlas takes time,
    // and agent runs keep saving progress meanwhile. Overwriting memory afterwards used to throw
    // those saves away (runs stuck "running", results reverting to an older state).
    const arrayDocs = await Promise.all(
      ARRAY_COLLECTIONS.map(async ([stateKey, colName]) => [
        stateKey,
        await db.collection(colName).find({}, { projection: { _id: 0, _docKey: 0 } }).toArray(),
      ]),
    );
    const mapDocs = await Promise.all(
      MAP_COLLECTIONS.map(async ([stateKey, colName]) => [
        stateKey,
        await db.collection(colName).find({}, { projection: { _id: 0 } }).toArray(),
      ]),
    );
    const settingsDoc = await db
      .collection("admin_settings")
      .findOne({ _docKey: "singleton" }, { projection: { _id: 0, _docKey: 0 } });

    // From here on there is no await, so nothing can change memory while we apply the result.
    // If anything was changed locally and not yet saved, keep it: the next sync saves it first.
    if (lastLoadedAt > 0 && (writeEpoch !== epochAtStart || isDirty())) {
      lastLoadedAt = Date.now();
      return;
    }

    for (const [stateKey, docs] of arrayDocs) {
      shared[stateKey].splice(0, shared[stateKey].length, ...docs);
      lastSnapshots.set(stateKey, JSON.stringify(shared[stateKey]));
    }
    for (const [stateKey, docs] of mapDocs) {
      shared[stateKey].clear();
      for (const d of docs) {
        if (d.key !== undefined) shared[stateKey].set(d.key, d.value);
      }
      lastSnapshots.set(stateKey, JSON.stringify([...shared[stateKey].entries()]));
    }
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
    // Reads are answered from memory straight away. Re-reading every collection from Atlas takes
    // several seconds, and doing it inside the request made a page load (login, publishing) wait
    // that long every few seconds. The refresh now runs in the background, one at a time.
    if (refreshIfStale && Date.now() - lastLoadedAt > 5000) refreshInBackground();
  }

  let refreshPromise = null;
  function refreshInBackground() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      // Flush local changes first: re-hydrating over unsynced rows (e.g. a running agent run)
      // made later updates fail with "Run is no longer active".
      await scheduleSync();
      if (isDirty()) {
        // Storage is failing: keep serving the in-memory state rather than overwrite it.
        lastLoadedAt = Date.now();
        return;
      }
      await hydrateAll();
    })()
      .catch((error) => {
        // Keep serving memory; try again after the next stale interval.
        lastLoadedAt = Date.now();
        console.error("[mongo-store] Background refresh failed:", error?.message || error);
      })
      .finally(() => {
        refreshPromise = null;
      });
    return refreshPromise;
  }

  function isDirty() {
    return (
      ARRAY_COLLECTIONS.some(([k]) => lastSnapshots.get(k) !== JSON.stringify(shared[k])) ||
      MAP_COLLECTIONS.some(([k]) => lastSnapshots.get(k) !== JSON.stringify([...shared[k].entries()])) ||
      lastSnapshots.get("adminSettings") !== JSON.stringify(shared.adminSettings)
    );
  }

  async function syncDirtyCollections() {
    if (!db) return;
    const ops = [];

    for (const [stateKey, colName] of ARRAY_COLLECTIONS) {
      const currentJson = JSON.stringify(shared[stateKey]);
      if (lastSnapshots.get(stateKey) === currentJson) continue;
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
        })().then(() => lastSnapshots.set(stateKey, currentJson)),
      );
    }

    for (const [stateKey, colName] of MAP_COLLECTIONS) {
      const entries = [...shared[stateKey].entries()];
      const currentJson = JSON.stringify(entries);
      if (lastSnapshots.get(stateKey) === currentJson) continue;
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
        })().then(() => lastSnapshots.set(stateKey, currentJson)),
      );
    }

    const settingsJson = JSON.stringify(shared.adminSettings);
    if (lastSnapshots.get("adminSettings") !== settingsJson) {
      ops.push(
        db.collection("admin_settings").replaceOne(
          { _docKey: "singleton" },
          { ...shared.adminSettings, _docKey: "singleton" },
          { upsert: true },
        ).then(() => lastSnapshots.set("adminSettings", settingsJson)),
      );
    }

    // Settle every write so one failing collection cannot hide the others, then surface the failure.
    const results = await Promise.allSettled(ops);
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  }

  function scheduleSync() {
    // The chain itself never rejects; a failed collection stays "dirty" and is retried on the next sync.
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
    // Resolves once a running background refresh and queued writes have finished.
    async whenIdle() {
      if (refreshPromise) await refreshPromise;
      await writeChain;
    },
    async close() {
      if (refreshPromise) await refreshPromise;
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
        writeEpoch++;
        try {
          const result = await fn(...args);
          await scheduleSync();
          return result;
        } finally {
          writeEpoch++;
        }
      };
    }
  }

  // Provider settings live in MongoDB too: editable and audited from the admin panel.
  setAiConfigClient(createMongoAiConfigClient(() => wrapped.getDb()));

  return wrapped;
}
