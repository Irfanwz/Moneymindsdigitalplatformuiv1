import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import path from "path";
import { randomUUID } from "node:crypto";

import { config } from "./config.js";
import { buildErrorAlert, sendErrorAlert } from "./services/errorAlerts.js";
import { createAuthRouter } from "./routes/auth.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAdminConsoleRouter } from './routes/adminConsole.js';
import { createProfilesRouter } from "./routes/profiles.js";
import { createGroupsRouter } from "./routes/groups.js";
import { createTrainingsRouter } from "./routes/trainings.js";
import { createConnectionsRouter } from "./routes/connections.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { createPaymentsRouter, createPayoutsAdminRouter } from "./routes/payments.js";
import { createUploadRouter } from "./routes/upload.js";
import { createPublicRouter } from "./routes/public.js";
import { createTwoFARouter } from "./routes/twofa.js";
import { createMessagesRouter } from "./routes/messages.js";
import { createSessionsRouter } from "./routes/sessions.js";
import { createPrivacyRouter } from "./routes/privacy.js";
import { createExportRouter } from "./routes/export.js";
import { createMarketDataRouter } from "./routes/marketData.js";
import { createPredictionsRouter } from "./routes/predictions.js";
import { createVerificationRouter, createAdminVerificationRouter } from "./routes/verification.js";
import { createCredibilityRouter } from "./routes/credibility.js";
import { startPredictionCron } from "./cron/predictionCron.js";
import { startCredibilityCron } from "./cron/credibilityCron.js";
import { createAgentsRouter } from "./routes/agents.js";
import { createAiConfigRouter } from "./routes/aiConfig.js";
import { createTokenReportRouter } from "./routes/tokenReport.js";
import { startVerificationWorker } from "./services/agentService.js";
import { isKnownSpaPath, robotsTxt, sitemapXml } from "./seo.js";
import { applyContentModeration } from './services/contentModeration.js';

export function createApp(store, { backgroundJobs = process.env.NODE_ENV !== "test" && !process.env.VERCEL } = {}) {
  const app = express();
  applyContentModeration(store);
  app.set('trust proxy', 1);

  // The defaults allow images and media from this origin only, which blocks uploaded
  // photos (Supabase storage) and the landing page media once the app is live.
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "blob:", "https:"],
        "media-src": ["'self'", "blob:", "https:"],
      },
    },
  }));
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(cookieParser());
  app.use('/api/payments/webhook', express.raw({type:'application/json'}));
  app.use(express.json());

  app.get("/api/health", async (_req, res, next) => {
    try {
      await store.health();
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  app.use("/api/auth", createAuthRouter(store));
  app.use("/api/admin", createAdminRouter(store));
  app.use('/api/admin/console', createAdminConsoleRouter(store));
  app.use("/api", createProfilesRouter(store));
  app.use("/api", createGroupsRouter(store));
  app.use("/api/trainings", createTrainingsRouter(store));
  app.use("/api/connections", createConnectionsRouter(store));
  app.use("/api/messages", createMessagesRouter(store));
  app.use("/api/sessions", createSessionsRouter(store));
  app.use("/api/notifications", createNotificationsRouter(store));
  app.use("/api/payments", createPaymentsRouter(store));
  app.use("/api/admin/payouts", createPayoutsAdminRouter(store));
  app.use("/api/upload", createUploadRouter(store));
  app.use("/api/public", createPublicRouter(store));
  app.use("/api/2fa", createTwoFARouter(store));
  app.use("/api/export", createExportRouter(store));
  app.use("/api/privacy", createPrivacyRouter(store));
  app.use("/api/market", createMarketDataRouter());
  app.use("/api", createPredictionsRouter(store));
  app.use("/api/verify", createVerificationRouter(store));
  app.use("/api/admin/verifications", createAdminVerificationRouter(store));
  app.use("/api/credibility", createCredibilityRouter(store));
  app.use("/api/agents", createAgentsRouter(store));
  app.use("/api/admin/ai-config", createAiConfigRouter(store));
  app.use("/api/admin/token-report", createTokenReportRouter(store));

  // Check for expired predictions every minute; only queue work when due.
  if (backgroundJobs) startPredictionCron(store);
  // Start daily credibility score recalculation (9:30 AM — after predictions)
  if (backgroundJobs) startCredibilityCron(store);
  if (backgroundJobs) startVerificationWorker(store);

  app.get("/robots.txt", (_req, res) => { res.type("text/plain").send(robotsTxt(config.clientOrigin)); });
  app.get("/sitemap.xml", (_req, res) => { res.type("application/xml").send(sitemapXml(config.clientOrigin)); });

  // Keep unknown API paths out of the frontend SPA fallback.
  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "API route not found.", code: "API_NOT_FOUND" });
  });

  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(import.meta.dirname, "..", "dist");
    // Built assets carry a content hash, so they can be cached for good. A missing one
    // (an old tab after a redeploy) must be a 404, never the HTML page.
    app.use("/assets", express.static(path.join(distPath, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(distPath, { index: false }));
    app.get("/{*splat}", (req, res) => {
      res.set("Cache-Control", "no-cache");
      // Unknown URLs get a real 404 status; the page itself shows the "not found" screen.
      if (!isKnownSpaPath(req.path)) res.status(404);
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.use((error, _req, res, _next) => {
    const referenceId = randomUUID();
    // File-upload limits (too large, too many files, unexpected field) are the user's input, not a server fault.
    if (error?.name === "MulterError" && !error.status) {
      error.status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      if (error.code === "LIMIT_FILE_SIZE") error.message = "That file is too large.";
    }
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
    const message = error.type === "entity.parse.failed" ? "Invalid JSON request body."
      : status < 500 && error instanceof Error ? error.message : "Unexpected server error. Please try again later.";
    // Keep correlation and classification without logging request bodies,
    // provider keys, reset links or raw database messages.
    if (status >= 500) {
      const details = { referenceId, name: error.name, code: error.code };
      // In development, include the route and the error location so failures can be traced.
      if (process.env.NODE_ENV !== "production") {
        details.route = `${_req.method} ${_req.originalUrl?.split("?")[0]}`;
        details.message = error.message;
        details.at = String(error.stack || "").split("\n").slice(1, 4).map(line => line.trim()).join(" | ");
      }
      console.error("Request failed", details);
      // Monitoring: alert the on-call channel (redacted, throttled, never blocks the response).
      void sendErrorAlert(buildErrorAlert({ referenceId, error, status, method: _req.method, path: _req.originalUrl?.split("?")[0] || "" }));
    }
    res.status(status).json({ message, referenceId, ...(status < 500 && typeof error.code === "string" ? { code: error.code } : {}) });
  });

  return app;
}
