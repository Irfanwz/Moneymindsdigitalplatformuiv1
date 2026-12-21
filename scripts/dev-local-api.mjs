// Starts the API for local development without touching the live database.
//
//   node scripts/dev-local-api.mjs            in-memory storage (data resets on restart)
//   node scripts/dev-local-api.mjs --dev-db   MongoDB database "moneyminds_dev" (or DEV_MONGODB_DB)
//
// The .env file points at the database the live site uses. Values set here take
// precedence over .env (dotenv never overrides variables already set), so this
// server never reads from or writes to the live database. Background jobs follow it.
import { spawn } from "node:child_process";
import fs from "node:fs";
import dotenv from "dotenv";

const LIVE_DB = "moneyminds";
const useDevDb = process.argv.includes("--dev-db");

// Use the same port Vite proxies to (vite.config.ts reads API_PORT from .env.local).
const localEnv = fs.existsSync(".env.local") ? dotenv.parse(fs.readFileSync(".env.local")) : {};
const fileEnv = fs.existsSync(".env") ? dotenv.parse(fs.readFileSync(".env")) : {};

const env = {
  ...process.env,
  API_PORT: process.env.API_PORT || localEnv.API_PORT || "3002",
  NODE_ENV: "development",
  SUPABASE_URL: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_DB_URL: "",
};

if (useDevDb) {
  const devDb = process.env.DEV_MONGODB_DB || localEnv.DEV_MONGODB_DB || "moneyminds_dev";
  if (devDb === LIVE_DB) {
    console.error(`Refusing to start: "${LIVE_DB}" is the live database.`);
    process.exit(1);
  }
  if (!(process.env.MONGODB_URI || fileEnv.MONGODB_URI)) {
    console.error("MONGODB_URI is missing from .env.");
    process.exit(1);
  }
  env.MONGODB_DB = devDb;
  console.log(`[dev-local-api] Using MongoDB database "${devDb}" (the live "${LIVE_DB}" database is not used).`);
} else {
  env.MONGODB_URI = "";
}

const child = spawn(process.execPath, ["--watch", "server/index.js"], { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
