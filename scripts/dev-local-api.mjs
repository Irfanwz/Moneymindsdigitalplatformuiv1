// Starts the API for local development with in-memory storage on port 3002.
// The .env file may point at a shared database; empty values here take
// precedence over .env (dotenv never overrides variables already set), so this
// server never reads from or writes to it. Background jobs stay local too.
import { spawn } from "node:child_process";

const env = {
  ...process.env,
  API_PORT: process.env.API_PORT || "3002",
  NODE_ENV: "development",
  MONGODB_URI: "",
  SUPABASE_URL: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_DB_URL: "",
};

const child = spawn(process.execPath, ["--watch", "server/index.js"], { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
