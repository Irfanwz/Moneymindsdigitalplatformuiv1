import { randomUUID } from "node:crypto";

// Minimal in-memory stand-in for the parts of supabase-js the stores use:
// from(table).select/insert/upsert/update/delete + eq/in/order/limit + single/maybeSingle + count/head.
export function createFakeSupabase(seed = {}, conflictKeys = {}) {
  const db = { ...seed };
  const rowsOf = (table) => (db[table] ??= []);
  function from(table) {
    const state = { op: "select", filters: [], payload: null, opts: {}, head: false, countMode: null, mode: null };
    let affected = null;
    const matches = (row) => state.filters.every((f) => f(row));
    function execute() {
      const rows = rowsOf(table);
      if (state.op === "select") {
        const found = rows.filter(matches);
        if (state.head) return { data: null, count: found.length, error: null };
        return { data: found.map((r) => ({ ...r })), count: state.countMode ? found.length : null, error: null };
      }
      if (state.op === "insert" || state.op === "upsert") {
        const payloads = Array.isArray(state.payload) ? state.payload : [state.payload];
        affected = [];
        for (const payload of payloads) {
          const keys = state.opts.onConflict ? state.opts.onConflict.split(",") : conflictKeys[table];
          const existing = keys && rows.find((r) => keys.every((k) => r[k] === payload[k]));
          if (existing) {
            if (state.op === "insert") return { data: null, error: { code: "23505", message: "duplicate key" } };
            if (!state.opts.ignoreDuplicates) { Object.assign(existing, payload); affected.push(existing); }
          } else {
            const row = { id: randomUUID(), created_at: new Date().toISOString(), ...payload };
            rows.push(row);
            affected.push(row);
          }
        }
        return { data: affected.map((r) => ({ ...r })), error: null };
      }
      if (state.op === "update") {
        affected = rows.filter(matches);
        for (const row of affected) Object.assign(row, state.payload);
        return { data: affected.map((r) => ({ ...r })), error: null };
      }
      if (state.op === "delete") {
        const keep = rows.filter((r) => !matches(r));
        const removed = rows.length - keep.length;
        db[table] = keep;
        return { data: null, count: removed, error: null };
      }
      return { data: null, error: { message: "unsupported" } };
    }
    const finish = () => {
      const result = execute();
      if (state.mode && !result.error) {
        const list = result.data || [];
        if (state.mode === "single" && list.length !== 1) return { data: null, error: { message: "Expected one row" } };
        return { data: list[0] ?? null, error: null };
      }
      return result;
    };
    const api = {
      select(_cols, opts = {}) { state.countMode = opts.count; state.head = Boolean(opts.head); return api; },
      eq(key, value) { state.filters.push((r) => r[key] === value); return api; },
      in(key, values) { state.filters.push((r) => values.includes(r[key])); return api; },
      like() { return api; },
      order() { return api; },
      limit() { return api; },
      range() { return api; },
      insert(payload) { state.op = "insert"; state.payload = payload; return api; },
      upsert(payload, opts = {}) { state.op = "upsert"; state.payload = payload; state.opts = opts; return api; },
      update(payload) { state.op = "update"; state.payload = payload; return api; },
      delete() { state.op = "delete"; return api; },
      maybeSingle() { state.mode = "maybe"; return Promise.resolve(finish()); },
      single() { state.mode = "single"; return Promise.resolve(finish()); },
      then(resolve, reject) { return Promise.resolve(finish()).then(resolve, reject); },
    };
    return api;
  }
  return { from, db, rpc: async () => ({ data: null, error: { message: "rpc not available in the fake" } }) };
}
