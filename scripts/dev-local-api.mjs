// Starts the API for local development with in-memory storage (data resets on restart).
//
// The .env file points at the database the live site uses. Values set here take
// precedence over .env (dotenv never overrides variables already set), so this
// server never reads from or writes to it. Background jobs stay local too.
import { spawn } from "node:child_process";
import fs from "node:fs";
import dotenv from "dotenv";

// Use the same port Vite proxies to (vite.config.ts reads API_PORT from .env.local).
const localEnv = fs.existsSync(".env.local") ? dotenv.parse(fs.readFileSync(".env.local")) : {};

const env = {
  ...process.env,
  API_PORT: process.env.API_PORT || localEnv.API_PORT || "3002",
  NODE_ENV: "development",
  MONGODB_URI: "",
  SUPABASE_URL: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_DB_URL: "",
};

const child = spawn(process.execPath, ["--watch", "server/index.js"], { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
