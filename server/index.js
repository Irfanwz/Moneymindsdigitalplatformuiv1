import { shouldSeedDemoAccounts } from "./bootstrapPolicy.js";
import { hashPassword } from "./auth.js";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { store } from "./store/index.js";
import { createMemoryStore } from "./store/memoryStore.js";
import { seedDemoProfiles } from "./seed.js";
import { runMigrations } from "./migrations/runner.js";

async function bootstrap() {
  // Finish schema upgrades before admin/bootstrap writes, HTTP requests or jobs.
  await runMigrations();
  const passwordHash = await hashPassword(config.adminPassword);

  let activeStore = store;
  try {
    await activeStore.ensureAdminAccount({
      fullName: config.adminName,
      email: config.adminEmail,
      passwordHash,
    });
  } catch (error) {
    if (config.nodeEnv === "development" && (activeStore.mode === "supabase" || activeStore.mode === "mongodb")) {
      console.warn(
        `\n⚠️  [WARN] Failed to connect to ${activeStore.mode} (${error.message}).`
      );
      console.warn(
        `⚠️  Falling back to in-memory storage so the server can run locally.\n`
      );
      activeStore = createMemoryStore();
      await activeStore.ensureAdminAccount({
        fullName: config.adminName,
        email: config.adminEmail,
        passwordHash,
      });
    } else {
      throw error;
    }
  }

  if (shouldSeedDemoAccounts(config.nodeEnv, process.env.SEED_DEMO_PROFILES, activeStore.mode)) {
    console.log("Seeding development demo profiles...");
    await seedDemoProfiles(activeStore);
  }

  const app = createApp(activeStore);

  const server = app.listen(config.apiPort, () => {
    console.log(
      `MoneyMinds API listening on http://127.0.0.1:${config.apiPort} using ${activeStore.mode} storage`,
    );
    console.log(`Bootstrap admin: ${config.adminEmail}`);
  });

  server.on("error", (error) => {
    if (error?.code === "EADDRINUSE") {
      console.error(`Port ${config.apiPort} is already in use. Update API_PORT in .env or stop the conflicting process.`);
    } else {
      console.error("MoneyMinds API server error:", error);
    }
    process.exitCode = 1;
  });

  // `docker stop` and redeploys send SIGTERM: finish open requests before leaving.
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.once(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 8000).unref();
    });
  }
}

bootstrap().catch((error) => {
  console.error("Failed to start MoneyMinds API", error);
  process.exitCode = 1;
});
