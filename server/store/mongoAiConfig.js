// Minimal Supabase-style adapter over one MongoDB collection, so the AI settings store
// (services/aiConfigStore.js) saves and reads provider settings on MongoDB as well.
// It supports only the calls aiConfigStore makes:
//   from(t).select(cols).eq("singleton", true).maybeSingle()
//   from(t).select(cols).limit(n)            (awaited)
//   from(t).upsert(row, { onConflict })
const COLLECTION = "ai_provider_config";

export function createMongoAiConfigClient(getDb) {
  const strip = ({ _id, _docKey, ...row }) => row;
  const fail = (error) => ({ data: null, error: { message: error?.message || "Storage error", code: "MONGO_ERROR" } });
  return {
    from(table) {
      if (table !== COLLECTION) throw new Error(`Unsupported table ${table}`);
      return {
        select() {
          const state = { singleton: false, limit: null };
          const run = async (single) => {
            try {
              const col = (await getDb()).collection(COLLECTION);
              const doc = await col.findOne({ _docKey: "singleton" });
              if (single) return { data: doc ? strip(doc) : null, error: null };
              return { data: doc ? [strip(doc)] : [], error: null };
            } catch (error) { return fail(error); }
          };
          const builder = {
            eq(column, value) { if (column === "singleton" && value === true) state.singleton = true; return builder; },
            limit(n) { state.limit = n; return builder; },
            maybeSingle: () => run(true),
            then: (resolve, reject) => run(false).then(resolve, reject),
          };
          return builder;
        },
        async upsert(row) {
          try {
            const col = (await getDb()).collection(COLLECTION);
            // $set keeps stored keys that this save did not touch, like a column-wise upsert.
            await col.updateOne({ _docKey: "singleton" }, { $set: { ...row, _docKey: "singleton" } }, { upsert: true });
            return { error: null };
          } catch (error) { return { error: { message: error?.message || "Storage error" } }; }
        },
      };
    },
  };
}
