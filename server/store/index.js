import { config, isMongoConfigured, isSupabaseConfigured } from "../config.js";
import { createMemoryStore } from "./memoryStore.js";
import { createMongoStore } from "./mongoStore.js";
import { createSupabaseStore } from "./supabaseStore.js";

export const store = isMongoConfigured
  ? createMongoStore({
      mongoUri: config.mongoUri,
      mongoDbName: config.mongoDbName,
    })
  : isSupabaseConfigured
    ? createSupabaseStore({
        supabaseUrl: config.supabaseUrl,
        supabaseServiceRoleKey: config.supabaseServiceRoleKey,
      })
    : createMemoryStore();
