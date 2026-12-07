import { Router } from "express";
import {
  createAuthenticate,
  requireAdmin,
  requirePermission,
} from "../middleware/auth.js";
import { sanitizeUser } from "../auth.js";
import { config } from "../config.js";
import { withSignedDocUrls } from "../services/privateStorage.js";
import { buildErrorAlert, sendErrorAlert } from "../services/errorAlerts.js";
import { visibleApplication, sendApplicationDocument } from "../applicationDocuments.js";
import {
  adminCan,
  ADMIN_ACTION_PERMISSIONS,
} from "../../shared/adminPermissions.js";

export function createAdminConsoleRouter(store) {
  const router = Router();
  router.use(createAuthenticate(store), requireAdmin);
  router.get("/users/:id/application-documents/:documentId", requirePermission("reviews"), async (req, res, next) => {
    try { await sendApplicationDocument(store, req.params.id, req.params.documentId, res); }
    catch (error) { next(error); }
  });
  router.get(
    "/overview",
    requirePermission("overview"),
    async (req, res, next) => {
      try {
        const [users, runs, allReports] = await Promise.all([
          store.listUsers({}),
          store.listAgentRuns({ limit: 100 }),
          store.listVerificationStatuses(),
        ]);
        const userIds=new Set(users.map(u=>u.id));
        const reports=allReports.filter(report=>userIds.has(report.userId));
        const reviewed = users.filter(
          (u) =>
            u.approvedAt && new Date(u.approvedAt) >= new Date(u.createdAt),
        );
        res.json({
          users: {
            total: users.length,
            pending: users.filter((u) => u.status === "pending").length,
            approved: users.filter((u) => u.status === "approved").length,
            rejected: users.filter((u) => u.status === "rejected").length,
            suspended: users.filter((u) => u.isSuspended).length,
          },
          backgroundChecks: {
            complete: reports.filter((r) => r.status === "complete").length,
            review: reports.filter(
              (r) => r.status === "complete" && r.recommendation === "review",
            ).length,
            missing: users.filter(
              (u) =>
                !reports.some(
                  (r) => r.userId === u.id && r.status === "complete",
                ),
            ).length,
          },
          agents: {
            active: runs.filter((r) => ["queued", "running"].includes(r.status))
              .length,
            failed: runs.filter((r) => r.status === "failed").length,
            completed: runs.filter((r) => r.status === "completed").length,
            sampleSize: runs.length,
          },
          averageApprovalHours: reviewed.length
            ? reviewed.reduce(
                (sum, u) =>
                  sum +
                  (new Date(u.approvedAt) - new Date(u.createdAt)) / 3600000,
                0,
              ) / reviewed.length
            : null,
          generatedAt: new Date().toISOString(),
        });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get(
    "/settings",
    requirePermission("settings"),
    async (_req, res, next) => {
      try {
        res.json({ settings: await store.getAdminSettings() });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get(
    "/users",
    requirePermission("users.read"),
    async (_req, res, next) => {
      try {
        const users = await store.listUsers({ includeAdmins: true });
        res.json({ users: users.map(sanitizeUser) });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get(
    "/users/:id",
    requirePermission("users.read"),
    async (req, res, next) => {
      try {
        const user = await store.findUserById(req.params.id);
        if (!user) return res.status(404).json({ message: "User not found." });
        const [startup, investor, advisor] = await Promise.all([
          store.findStartupProfileByUserId(user.id),
          store.findInvestorProfileByUserId(user.id),
          store.findAdvisorProfileByUserId(user.id),
        ]);
        const canReview = adminCan(req.currentUser, "reviews");
        const [verification, documents, reviews] = canReview
          ? await Promise.all([
              store.findVerification(user.id),
              store.listProfileVerifications({ userId: user.id }),
              store.listAdminReviews(),
            ])
          : [null, [], []];
        res.json({
          user: sanitizeUser(user),
          profiles: { startup, investor, advisor },
          application: canReview ? visibleApplication(await store.getProfileApplication(user.id)) : null,
          verification,
          documents: await withSignedDocUrls(documents),
          review: reviews.find((r) => r.userId === user.id) || null,
        });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get(
    "/reviews",
    requirePermission("reviews"),
    async (_req, res, next) => {
      try {
        const [reviews, users, reports, documents] = await Promise.all([
          store.listAdminReviews(),
          store.listUsers({ includeAdmins: true }),
          store.listVerificationStatuses(),
          store.listProfileVerifications(),
        ]);
        res.json({
          reviews,
          users: users.map(sanitizeUser),
          reports,
          documents: await withSignedDocUrls(documents),
        });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get(
    "/content",
    requirePermission("content"),
    async (_req, res, next) => {
      try {
        const [items, users] = await Promise.all([
          store.listAdminContent(),
          store.listUsers({ includeAdmins: true }),
        ]);
        res.json({
          items: items.map((item) => ({
            ...item,
            ownerName:
              users.find((u) => u.id === item.ownerId)?.fullName ||
              "Deleted user",
          })),
        });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get(
    "/payments",
    requirePermission("payments"),
    async (_req, res, next) => {
      try {
        const [payments, users] = await Promise.all([
          store.listAdminPayments(),
          store.listUsers({ includeAdmins: true }),
        ]);
        res.json({
          payments: payments.map((p) => ({
            ...p,
            userName:
              users.find((u) => u.id === p.userId)?.fullName || "Deleted user",
          })),
          platformFeePercent: config.platformFeePercent,
        });
      } catch (e) {
        next(e);
      }
    },
  );
  router.get("/audit", requirePermission("audit"), async (_req, res, next) => {
    try {
      res.json({ events: await store.listAdminAudit() });
    } catch (e) {
      next(e);
    }
  });
  router.get(
    "/ecosystem",
    requirePermission("users.read"),
    async (_req, res, next) => {
      try {
        const users = await store.listUsers({ includeAdmins: false });
        const nonAdminUsers = users.filter((u) => !u.isAdmin);

        const enriched = [];
        const chunkSize = 15;
        for (let i = 0; i < nonAdminUsers.length; i += chunkSize) {
          const chunk = nonAdminUsers.slice(i, i + chunkSize);
          const chunkResults = await Promise.all(
            chunk.map(async (u) => {
              const [startup, investor, advisor, credibility] = await Promise.all([
                typeof store.findStartupProfileByUserId === "function"
                  ? store.findStartupProfileByUserId(u.id).catch(() => null)
                  : null,
                typeof store.findInvestorProfileByUserId === "function"
                  ? store.findInvestorProfileByUserId(u.id).catch(() => null)
                  : null,
                typeof store.findAdvisorProfileByUserId === "function"
                  ? store.findAdvisorProfileByUserId(u.id).catch(() => null)
                  : null,
                typeof store.getCredibilityScore === "function"
                  ? store.getCredibilityScore(u.id).catch(() => null)
                  : null,
              ]);
              return {
                user: sanitizeUser(u),
                startup,
                investor,
                advisor,
                credibility,
              };
            }),
          );
          enriched.push(...chunkResults);
        }

        const hasRole = (u, role) =>
          u.currentRole === role ||
          (Array.isArray(u.approvedRoles) && u.approvedRoles.includes(role)) ||
          (Array.isArray(u.requestedRoles) && u.requestedRoles.includes(role));

        const startups = enriched
          .filter((e) => hasRole(e.user, "startup") || e.startup)
          .map((e) => ({ ...e.user, profile: e.startup }));

        const investors = enriched
          .filter((e) => hasRole(e.user, "investor") || e.investor)
          .map((e) => ({ ...e.user, profile: e.investor }));

        const advisors = enriched
          .filter((e) => hasRole(e.user, "advisor") || e.advisor)
          .map((e) => ({
            ...e.user,
            profile: e.advisor,
            credibility: e.credibility,
          }));

        const countStats = (list) => ({
          total: list.length,
          approved: list.filter((x) => x.status === "approved" && !x.isSuspended).length,
          pending: list.filter((x) => x.status === "pending").length,
          suspended: list.filter((x) => x.isSuspended).length,
        });

        res.json({
          summary: {
            startups: countStats(startups),
            investors: countStats(investors),
            advisors: countStats(advisors),
          },
          startups,
          investors,
          advisors,
        });
      } catch (e) {
        next(e);
      }
    },
  );
  router.post("/actions", async (req, res, next) => {
    try {
      const { action, targetId, payload } = req.body || {};
      const permission = ADMIN_ACTION_PERMISSIONS[action];
      if (
        !permission ||
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload) ||
        typeof targetId !== "string"
      )
        return res.status(400).json({ message: "Invalid admin action." });
      if (!adminCan(req.currentUser, permission))
        return res.status(403).json({
          message: "Your administrator role does not allow this action.",
        });
      // Approval and document decisions use their existing notification routes.
      if (["user.approval", "document.decision"].includes(action))
        return res
          .status(400)
          .json({ message: "Use the review decision endpoint." });
      const keys = {
        "settings.update": [
          "registrationOpen",
          "maintenanceMode",
          "requireBackgroundCheck",
        ],
        "user.suspension": ["suspended", "reason"],
        "user.admin_role": ["role"],
        "review.update": ["assignedTo", "state", "notes"],
        "content.moderate": ["entityType", "hidden", "reason"],
      }[action];
      if (Object.keys(payload).some((k) => !keys.includes(k)))
        return res
          .status(400)
          .json({ message: "Unexpected fields in this action." });
      // Dual control: granting super-admin rights is only a request until a second super admin approves it.
      if (action === "user.admin_role" && payload.role === "super_admin") {
        const request = await store.createAdminRoleRequest(req.auth.userId, targetId, "super_admin");
        return res.status(202).json({ pending: true, requestId: request.id, message: "Request recorded. A second super admin must approve it before access is granted." });
      }
      await store.adminMutate(req.auth.userId, action, targetId, payload);
      res.json({ message: "Changes saved and recorded in the audit history." });
    } catch (e) {
      next(e);
    }
  });

  router.get("/role-requests", requirePermission("settings"), async (_req, res, next) => {
    try { res.json({ requests: await store.listAdminRoleRequests() }); } catch (e) { next(e); }
  });
  router.post("/role-requests/:id/decision", requirePermission("settings"), async (req, res, next) => {
    try {
      const decided = await store.decideAdminRoleRequest(String(req.params.id), req.auth.userId, req.body?.decision, req.body?.note ?? "");
      res.json({ message: decided.status === "approved" ? "Approved. The user is now a super admin." : "Request rejected.", request: decided });
    } catch (e) { next(e); }
  });
  // Sends a test alert to the configured monitoring webhook so on-call routing can be proven.
  router.post("/alerts/test", requirePermission("settings"), async (req, res, next) => {
    try {
      const delivered = await sendErrorAlert(buildErrorAlert({ referenceId: "test-alert", error: { name: "TestAlert" }, status: 500, method: "POST", path: "/api/admin/console/alerts/test" }));
      res.status(delivered ? 200 : 503).json({ delivered, configured: Boolean(config.errorAlertWebhookUrl) });
    } catch (e) { next(e); }
  });
  return router;
}
