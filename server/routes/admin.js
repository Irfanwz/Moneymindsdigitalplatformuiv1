import { Router } from "express";
import { approvalStatuses, normalizeRoles, sanitizeUser } from "../auth.js";
import { validate, approvalSchema } from "../schemas.js";
import { sendApprovalEmail, sendRejectionEmail } from "../email.js";
import { createAuthenticate, requirePermission } from "../middleware/auth.js";
import { paginate, trimText } from "../utils.js";
import { queueAgent } from "../services/agentService.js";

export function createAdminRouter(store) {
  const router = Router();
  const authenticate = createAuthenticate(store);

  router.get("/users", authenticate, requirePermission('users.read'), async (req, res, next) => {
    try {
      const requestedStatus = trimText(req.query.status);
      const status = approvalStatuses.includes(requestedStatus) ? requestedStatus : undefined;
      const users = await store.listUsers({ status });
      const { data, pagination } = paginate(users.map(sanitizeUser), req.query);
      res.json({ users: data, ...(pagination && { pagination }) });
    } catch (error) { next(error); }
  });

  router.patch("/users/:userId/approval", authenticate, requirePermission('reviews'), validate(approvalSchema), async (req, res, next) => {
    try {
      const userId = trimText(req.params.userId);
      const status = trimText(req.body?.status);
      const adminNotes = trimText(req.body?.adminNotes) || null;
      const rejectionReason = trimText(req.body?.rejectionReason) || null;
      const approvedRoles = normalizeRoles(req.body?.approvedRoles);

      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Approval status must be approved or rejected." });
      }
      if (status === "approved" && approvedRoles.length === 0) {
        return res.status(400).json({ message: "Choose at least one role before approving." });
      }

      const targetUser = await store.findUserById(userId);
      if (!targetUser || targetUser.isAdmin) {
        return res.status(404).json({ message: "User profile not found." });
      }

      // Granting access for the first time (or again after a rejection) needs the same
      // checks as the review screen, however the request is sent.
      if (status === "approved" && targetUser.status !== "approved") {
        const checks = req.body.complianceChecks;
        if (!(checks?.identity && checks.regulatory && checks.trackRecord)) {
          return res.status(400).json({ message: "Confirm all three compliance checks (identity, regulatory, track record) before approving." });
        }
        const reviewerNote = (adminNotes || "").split("[COMPLIANCE AUDIT")[0].trim();
        if (reviewerNote.length < 10 && !(await store.findVerification(userId))) {
          return res.status(400).json({ message: "No background check has been run for this applicant. Add a note (at least 10 characters) explaining how you verified them." });
        }
      }

      await store.adminMutate(req.auth.userId,'user.approval',userId, {
        status, approvedRoles, adminNotes, rejectionReason, approvedBy: req.auth.userId,
        ...(trimText(req.body?.manualOverrideReason) && { manualOverrideReason: trimText(req.body.manualOverrideReason) }),
      });
      const updatedUser = await store.findUserById(userId);

      try {
        await store.createNotification(userId, {
          title: status === "approved" ? "Profile Approved!" : "Profile Update",
          message: status === "approved"
            ? `Your profile has been approved with roles: ${approvedRoles.join(", ")}. Welcome to MoneyMinds!`
            : `Your profile application was not approved. ${rejectionReason || "Please contact support for more details."}`,
          type: status === "approved" ? "success" : "warning",
        });
      } catch { /* non-critical */ }

      try {
        if (status === "approved") {
          await sendApprovalEmail(targetUser.email, targetUser.fullName, approvedRoles);
        } else {
          await sendRejectionEmail(targetUser.email, targetUser.fullName, rejectionReason);
        }
      } catch { /* non-critical */ }

      res.json({
        message: status === "approved" ? "User profile approved successfully." : "User profile rejected successfully.",
        user: sanitizeUser(updatedUser),
      });
    } catch (error) { next(error); }
  });

  // GET /api/admin/users/:userId/verification — full AI report for one user
  router.get("/users/:userId/verification", authenticate, requirePermission('reviews'), async (req, res, next) => {
    try {
      const userId = trimText(req.params.userId);
      const verification = await store.findVerification(userId);
      if (!verification) {
        return res.status(404).json({ message: "No verification report found for this user." });
      }
      res.json({ verification });
    } catch (error) { next(error); }
  });

  // GET /api/admin/verifications/summary — counts by status/recommendation
  router.get("/verifications/summary", authenticate, requirePermission('reviews'), async (req, res, next) => {
    try {
      const summary = await store.getVerificationSummary();
      res.json({ summary });
    } catch (error) { next(error); }
  });

  // POST /api/admin/users/:userId/verification/retry — re-run agent for a user
  router.post("/users/:userId/verification/retry", authenticate, requirePermission('agents'), async (req, res, next) => {
    try {
      const userId = trimText(req.params.userId);
      const user = await store.findUserById(userId);
      if (!user) return res.status(404).json({ message: "User not found." });

      const run=await queueAgent(store,{userId,agentKey:"verification",targetId:userId});
      res.status(200).json({message:"Verification re-queued. Progress is available in Agent Activity.",run});
    } catch (error) { next(error); }
  });

  return router;
}
