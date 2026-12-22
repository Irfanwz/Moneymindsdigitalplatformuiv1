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

// Map collections whose values are Sets in memory (savedStartups: userId -> Set of startup ids).
// MongoDB cannot store a Set (it became an empty object, which lost the list and made reads throw),
// so they are stored as arrays and turned back into Sets on load (LIVE-11).
const SET_VALUED_MAPS = new Set(["savedStartups"]);
const storableValue = (value) => (value instanceof Set ? [...value] : value);
const setsAsArrays = (_key, value) => (value instanceof Set ? [...value] : value);
function loadedValue(stateKey, value) {
  if (!SET_VALUED_MAPS.has(stateKey)) return value;
  if (Array.isArray(value)) return new Set(value.filter((id) => typeof id === "string"));
  return new Set();
}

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
  // What MongoDB holds, as last saved or loaded: per collection, record key -> JSON of the record.
  // A save compares memory with this and writes only the records that changed. Saving whole
  // collections made each save take seconds once agent runs piled up (UAT LIVE-08).
  const docSnapshots = new Map();
  const fullSyncNeeded = new Set();
  let settingsSnapshot = null;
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
        await db.collection(colName).find({}, { projection: { _id: 0 } }).toArray(),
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
      const storedKeys = docs.map((d) => d._docKey);
      const items = docs.map(({ _docKey, ...item }) => item);
      shared[stateKey].splice(0, shared[stateKey].length, ...items);
      const snapshot = arraySnapshot(stateKey);
      docSnapshots.set(stateKey, snapshot);
      // Records written by scripts or older code may carry a different key, or none. Rewrite the
      // whole collection once on the next save so those records are replaced, not duplicated.
      const mismatched = items.some((item, i) => keyForItem(item, i) !== storedKeys[i]);
      if (mismatched) fullSyncNeeded.add(stateKey);
      else fullSyncNeeded.delete(stateKey);
    }
    for (const [stateKey, docs] of mapDocs) {
      shared[stateKey].clear();
      for (const d of docs) {
        if (d.key !== undefined) shared[stateKey].set(d.key, loadedValue(stateKey, d.value));
      }
      const snapshot = mapSnapshot(stateKey);
      docSnapshots.set(stateKey, snapshot);
      if (docs.some((d) => d.key === undefined)) fullSyncNeeded.add(stateKey);
      else fullSyncNeeded.delete(stateKey);
    }
    if (settingsDoc) {
      Object.keys(shared.adminSettings).forEach((k) => delete shared.adminSettings[k]);
      Object.assign(shared.adminSettings, settingsDoc);
    }
    settingsSnapshot = JSON.stringify(shared.adminSettings);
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

  function arraySnapshot(stateKey) {
    const snapshot = new Map();
    shared[stateKey].forEach((item, i) => snapshot.set(keyForItem(item, i), JSON.stringify(item)));
    return snapshot;
  }

  function mapSnapshot(stateKey) {
    const snapshot = new Map();
    for (const [k, value] of shared[stateKey]) snapshot.set(String(k), JSON.stringify(value, setsAsArrays));
    return snapshot;
  }

  function sameSnapshot(a, b) {
    if (!a || a.size !== b.size) return false;
    for (const [k, json] of b) if (a.get(k) !== json) return false;
    return true;
  }

  function isDirty() {
    return (
      fullSyncNeeded.size > 0 ||
      ARRAY_COLLECTIONS.some(([k]) => !sameSnapshot(docSnapshots.get(k), arraySnapshot(k))) ||
      MAP_COLLECTIONS.some(([k]) => !sameSnapshot(docSnapshots.get(k), mapSnapshot(k))) ||
      settingsSnapshot !== JSON.stringify(shared.adminSettings)
    );
  }

  // Writes the records of one collection that differ from what MongoDB holds, and deletes the ones
  // that are gone. `docFor(key)` builds the stored document. Everything up to the first await runs
  // at once, so the records copied into the write are the ones the snapshot describes.
  async function syncCollection(stateKey, colName, current, { keyField, docFor }) {
    const previous = docSnapshots.get(stateKey) || new Map();
    const full = fullSyncNeeded.has(stateKey);
    if (!full && sameSnapshot(previous, current)) return;
    const col = db.collection(colName);
    const bulk = [];
    for (const [k, json] of current) {
      if (!full && previous.get(k) === json) continue;
      bulk.push({ replaceOne: { filter: { [keyField]: k }, replacement: docFor(k), upsert: true } });
    }
    if (bulk.length) await col.bulkWrite(bulk, { ordered: false });
    if (full) {
      // Also removes records stored without a key or under a key memory no longer uses.
      await col.deleteMany({ [keyField]: { $nin: [...current.keys()] } });
    } else {
      const removed = [...previous.keys()].filter((k) => !current.has(k));
      if (removed.length) await col.deleteMany({ [keyField]: { $in: removed } });
    }
    docSnapshots.set(stateKey, current);
    fullSyncNeeded.delete(stateKey);
  }

  async function syncDirtyCollections() {
    if (!db) return;
    const ops = [];

    for (const [stateKey, colName] of ARRAY_COLLECTIONS) {
      const byKey = new Map();
      shared[stateKey].forEach((item, i) => byKey.set(keyForItem(item, i), item));
      const current = new Map([...byKey].map(([k, item]) => [k, JSON.stringify(item)]));
      ops.push(
        syncCollection(stateKey, colName, current, {
          keyField: "_docKey",
          docFor: (k) => ({ ...structuredClone(byKey.get(k)), _docKey: k }),
        }),
      );
    }

    for (const [stateKey, colName] of MAP_COLLECTIONS) {
      const byKey = new Map();
      for (const [k, value] of shared[stateKey]) byKey.set(String(k), value);
      const current = new Map([...byKey].map(([k, value]) => [k, JSON.stringify(value, setsAsArrays)]));
      ops.push(
        syncCollection(stateKey, colName, current, {
          keyField: "key",
          docFor: (k) => ({ key: k, value: structuredClone(storableValue(byKey.get(k))) }),
        }),
      );
    }

    const settingsJson = JSON.stringify(shared.adminSettings);
    if (settingsSnapshot !== settingsJson) {
      ops.push(
        db.collection("admin_settings").replaceOne(
          { _docKey: "singleton" },
          { ...JSON.parse(settingsJson), _docKey: "singleton" },
          { upsert: true },
        ).then(() => { settingsSnapshot = settingsJson; }),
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
