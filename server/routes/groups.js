import { Router } from "express";
import { canManageGroupContent, canReadGroupContent, canSelfJoinGroup, requireSignalAccess } from "../groupAccess.js";
import { normalizeGroupInput, normalizeSignalInput } from "../advisorGroups.js";
import { createAuthenticate, requireApprovedRole } from "../middleware/auth.js";
import { paginate, trimText } from "../utils.js";
import { isInternalUser } from "../internalAccounts.js";
import { queueSignalAgents } from "../services/agentService.js";
import { validateFeeCap } from "../services/credibilityService.js";

export function createGroupsRouter(store) {
  const router = Router();
  const authenticate = createAuthenticate(store);
  const requireAdvisorRole = requireApprovedRole("advisor");
  const signalAccess = requireSignalAccess(store);

  // --- Browse Groups ---
  router.get("/groups/browse", authenticate, async (req, res, next) => {
    try {
      const viewer = await store.findUserById(req.auth.userId);
      const all = await store.listPublicGroups();
      // Groups run by internal accounts are only shown to administrators and other internal accounts.
      const showInternal = viewer?.isAdmin || isInternalUser(viewer);
      const owners = new Map();
      for (const g of all) if (!owners.has(g.advisorId)) owners.set(g.advisorId, await store.findUserById(g.advisorId));
      const groups = all.filter((g) => showInternal || !isInternalUser(owners.get(g.advisorId)));
      const memberships = await store.listUserMemberships(req.auth.userId);
      const joinedGroupIds = new Set(memberships.map((m) => m.groupId));
      // The next fee this viewer still owes, if any: a group can charge a joining fee AND a monthly
      // fee, and its signals stay closed until both are paid (see canReadGroupContent).
      const paymentDue = async (g) => {
        if (!g.isPaid || g.advisorId === req.auth.userId) return null;
        if (Number(g.joiningFee) > 0 && !await store.hasActivePayment(req.auth.userId, "group_join", g.id)) return "group_join";
        if (Number(g.monthlyFee) > 0 && !await store.hasActivePayment(req.auth.userId, "group_monthly", g.id)) return "group_monthly";
        return null;
      };
      const enriched = await Promise.all(groups.map(async (g) => {
        const advisor = owners.get(g.advisorId);
        return { ...g, advisorName: advisor?.fullName || "Unknown", isJoined: joinedGroupIds.has(g.id), paymentDue: await paymentDue(g) };
      }));
      const { data, pagination } = paginate(enriched, req.query);
      res.json({ groups: data, ...(pagination && { pagination }) });
    } catch (error) { next(error); }
  });

  // --- Advisor Groups CRUD ---
  router.post("/advisor/groups", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const input = normalizeGroupInput(req.body);
      if (input.name.length < 2) return res.status(400).json({ message: "Group name is required." });

      // Enforce credibility-based fee cap
      const joiningFee = parseFloat(input.joiningFee) || 0;
      const monthlyFee = parseFloat(input.monthlyFee) || 0;
      if (joiningFee > 0 || monthlyFee > 0) {
        const profile = await store.findAdvisorProfileByUserId(req.auth.userId);
        const feeCheck = validateFeeCap(profile?.credibilityScore ?? null, joiningFee, monthlyFee);
        if (!feeCheck.allowed) {
          return res.status(403).json({ message: feeCheck.reason, maxJoinFee: feeCheck.maxJoinFee, maxMonthlyFee: feeCheck.maxMonthlyFee });
        }
      }

      const group = await store.createGroup(req.auth.userId, input);
      res.status(201).json({ message: "Group created successfully.", group });
    } catch (error) { next(error); }
  });

  router.get("/advisor/groups", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const groups = await store.listGroupsByAdvisor(req.auth.userId);
      res.json({ groups });
    } catch (error) { next(error); }
  });

  router.get("/advisor/groups/:groupId", authenticate, async (req, res, next) => {
    try {
      const group = await store.findGroupById(trimText(req.params.groupId));
      if (!group) return res.status(404).json({ message: "Group not found." });
      if (group.isPrivate && !await canReadGroupContent(store, req.currentUser, group)) return res.status(404).json({ message: "Group not found." });
      res.json({ group });
    } catch (error) { next(error); }
  });

  router.put("/advisor/groups/:groupId", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const existing = await store.findGroupById(groupId);
      if (!existing || existing.advisorId !== req.auth.userId) return res.status(404).json({ message: "Group not found." });
      const input = normalizeGroupInput(req.body);
      if (input.name.length < 2) return res.status(400).json({ message: "Group name is required." });

      // Enforce credibility-based fee cap
      const joiningFee = parseFloat(input.joiningFee) || 0;
      const monthlyFee = parseFloat(input.monthlyFee) || 0;
      if (joiningFee > 0 || monthlyFee > 0) {
        const profile = await store.findAdvisorProfileByUserId(req.auth.userId);
        const feeCheck = validateFeeCap(profile?.credibilityScore ?? null, joiningFee, monthlyFee);
        if (!feeCheck.allowed) {
          return res.status(403).json({ message: feeCheck.reason, maxJoinFee: feeCheck.maxJoinFee, maxMonthlyFee: feeCheck.maxMonthlyFee });
        }
      }

      const group = await store.updateGroup(groupId, input);
      res.json({ message: "Group updated successfully.", group });
    } catch (error) { next(error); }
  });

  router.delete("/advisor/groups/:groupId", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const existing = await store.findGroupById(groupId);
      if (!existing || existing.advisorId !== req.auth.userId) return res.status(404).json({ message: "Group not found." });
      await store.deleteGroup(groupId);
      res.json({ message: "Group deleted successfully." });
    } catch (error) { next(error); }
  });

  // --- Join / Leave ---
  router.post("/advisor/groups/:groupId/join", authenticate, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const group = await store.findGroupById(groupId);
      if (!group) return res.status(404).json({ message: "Group not found." });
      if (!await canSelfJoinGroup(store, req.currentUser, group)) return res.status(403).json({ message: "This private group requires an invitation. Self-enrollment is unavailable." });
      if (group.isPaid && (Number(group.joiningFee)>0 || Number(group.monthlyFee)>0) && !await store.hasActivePayment(req.auth.userId,'group_join',groupId) && !await store.hasActivePayment(req.auth.userId,'group_monthly',groupId)) return res.status(402).json({message:'Complete payment before joining this group.'});
      const member = await store.joinGroup(groupId, req.auth.userId);
      try {
        await store.createNotification(group.advisorId, { title: "New Group Member", message: `Someone joined your group "${group.name}".`, type: "info" });
      } catch { /* non-critical */ }
      res.status(201).json({ message: "Joined group successfully.", member });
    } catch (error) { next(error); }
  });

  router.post("/advisor/groups/:groupId/leave", authenticate, async (req, res, next) => {
    try {
      await store.leaveGroup(trimText(req.params.groupId), req.auth.userId);
      res.json({ message: "Left group successfully." });
    } catch (error) { next(error); }
  });

  // --- Members ---
  router.get("/advisor/groups/:groupId/members", authenticate, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const group = await store.findGroupById(groupId);
      if (!group) return res.status(404).json({ message: "Group not found." });
      if (!canManageGroupContent(req.currentUser, group)) return res.status(404).json({ message: "Group not found." });
      const members = await store.listGroupMembers(groupId);
      const enriched = await Promise.all(members.map(async (m) => {
        const user = await store.findUserById(m.userId);
        return { ...m, userName: user?.fullName || "Unknown", email: user?.email || "" };
      }));
      res.json({ members: enriched });
    } catch (error) { next(error); }
  });

  router.delete("/advisor/groups/:groupId/members/:userId", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const userId = trimText(req.params.userId);
      const group = await store.findGroupById(groupId);
      if (!group || group.advisorId !== req.auth.userId) return res.status(404).json({ message: "Group not found." });
      await store.removeGroupMember(groupId, userId);
      try {
        await store.createNotification(userId, { title: "Removed from Group", message: `You have been removed from the group "${group.name}".`, type: "warning" });
      } catch { /* non-critical */ }
      res.json({ message: "Member removed successfully." });
    } catch (error) { next(error); }
  });

  // --- Signals ---
  router.post("/advisor/groups/:groupId/signals", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const group = await store.findGroupById(groupId);
      if (!group || group.advisorId !== req.auth.userId) return res.status(404).json({ message: "Group not found." });
      const input = normalizeSignalInput(req.body);
      if (input.title.length < 2) return res.status(400).json({ message: "Title is required." });
      const signal = await store.createSignal(groupId, req.auth.userId, input);
      if (input.notifyMembers) {
        // Best effort: a notification problem must never fail the publish.
        try {
          const members = await store.listGroupMembers(groupId);
          const label = input.postType === "post" ? "post" : "signal";
          await Promise.allSettled(members.filter(m => m.userId !== req.auth.userId).map(m => store.createNotification(m.userId, {
            title: `New ${label} in ${group.name}`,
            message: input.title,
            type: "info",
          })));
        } catch { /* non-critical */ }
      }
      // Fire-and-forget: parse prediction + fetch baseline price in background
      let agentError;
      try { await queueSignalAgents(store,signal); }
      catch(error) { agentError="Published, but AI processing could not start. Check Agent Activity for database setup."; }
      res.status(201).json({ message: agentError || "Published. AI analysis has started.", signal, agentError });
    } catch (error) { next(error); }
  });

  router.get("/advisor/groups/:groupId/signals", authenticate, async (req, res, next) => {
    try {
      const groupId = trimText(req.params.groupId);
      const group = await store.findGroupById(groupId);
      if (!group) return res.status(404).json({ message: "Group not found." });
      if (!await canReadGroupContent(store, req.currentUser, group)) return res.status(404).json({ message: "Group not found." });
      const signals = await store.listSignalsByGroup(groupId);
      const { data, pagination } = paginate(signals, req.query);
      res.json({ signals: data, ...(pagination && { pagination }) });
    } catch (error) { next(error); }
  });

  router.put("/advisor/groups/:groupId/signals/:signalId", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const signalId = trimText(req.params.signalId);
      const signal = await store.findSignalById(signalId);
      if (!signal || signal.groupId !== req.params.groupId || signal.advisorId !== req.auth.userId) return res.status(404).json({ message: "Signal not found." });
      const input = normalizeSignalInput(req.body);
      if (input.title.length < 2) return res.status(400).json({ message: "Title is required." });
      if(signal.predictionCheckDate || signal.predictionCheckedAt) return res.status(409).json({message:"This signal has a recorded prediction. Publish a new signal to preserve its original evidence and accuracy history."});
      const active=await store.listAgentRuns({targetId:signalId,limit:200});
      if(active.some(r=>["queued","running"].includes(r.status))) return res.status(409).json({message:"AI is processing this signal. Wait for the run to finish before editing."});
      // A request without the disclosure field must not erase the one already published.
      if (req.body?.conflictDisclosure === undefined) input.conflictDisclosure = signal.conflictDisclosure ?? "";
      const updated = await store.updateSignal(signalId, {...input,resetAnalysis:true});
      let agentError;
      try { await queueSignalAgents(store,updated); } catch { agentError="Signal saved, but AI processing could not restart. Check Agent Activity."; }
      res.json({ message:agentError || "Signal updated. AI analysis restarted.", signal:updated,agentError });
    } catch (error) { next(error); }
  });

  router.delete("/advisor/groups/:groupId/signals/:signalId", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const signalId = trimText(req.params.signalId);
      const signal = await store.findSignalById(signalId);
      if (!signal || signal.groupId !== req.params.groupId || signal.advisorId !== req.auth.userId) return res.status(404).json({ message: "Signal not found." });
      await store.deleteSignal(signalId);
      res.json({ message: "Signal deleted successfully." });
    } catch (error) { next(error); }
  });

  // --- Comments ---
  router.get("/signals/:signalId/comments", authenticate, signalAccess, async (req, res, next) => {
    try {
      const signalId = trimText(req.params.signalId);
      const comments = await store.listCommentsBySignal(signalId);
      const enriched = await Promise.all(comments.map(async (c) => {
        const user = await store.findUserById(c.userId);
        return { ...c, userName: user?.fullName || "Unknown" };
      }));
      res.json({ comments: enriched });
    } catch (error) { next(error); }
  });

  router.post("/signals/:signalId/comments", authenticate, signalAccess, async (req, res, next) => {
    try {
      const signalId = trimText(req.params.signalId);
      const content = trimText(req.body?.content);
      if (!content) return res.status(400).json({ message: "Comment content is required." });
      const signal = await store.findSignalById(signalId);
      if (!signal) return res.status(404).json({ message: "Signal not found." });
      const comment = await store.createComment(signalId, req.auth.userId, content);
      const user = await store.findUserById(req.auth.userId);
      res.status(201).json({ message: "Comment added.", comment: { ...comment, userName: user?.fullName || "Unknown" } });
    } catch (error) { next(error); }
  });

  router.delete("/signals/:signalId/comments/:commentId", authenticate, signalAccess, async (req, res, next) => {
    try {
      const commentId = trimText(req.params.commentId);
      const comment = await store.findCommentById(commentId);
      if (!comment || comment.signalId !== req.params.signalId) return res.status(404).json({ message: "Comment not found." });
      if (comment.userId !== req.auth.userId) {
        const signal = await store.findSignalById(comment.signalId);
        if (!signal || signal.advisorId !== req.auth.userId) return res.status(403).json({ message: "Not authorized to delete this comment." });
      }
      await store.deleteComment(commentId);
      res.json({ message: "Comment deleted." });
    } catch (error) { next(error); }
  });

  // --- Reactions ---
  router.get("/signals/:signalId/reactions", authenticate, signalAccess, async (req, res, next) => {
    try {
      const reactions = await store.listReactionsBySignal(trimText(req.params.signalId));
      res.json({ reactions });
    } catch (error) { next(error); }
  });

  router.post("/signals/:signalId/reactions", authenticate, signalAccess, async (req, res, next) => {
    try {
      const signalId = trimText(req.params.signalId);
      const reaction = trimText(req.body?.reaction);
      if (!["like", "insightful", "bearish", "bullish"].includes(reaction)) {
        return res.status(400).json({ message: "Invalid reaction type." });
      }
      const signal = await store.findSignalById(signalId);
      if (!signal) return res.status(404).json({ message: "Signal not found." });
      const result = await store.toggleReaction(signalId, req.auth.userId, reaction);
      res.json({ message: result.added ? "Reaction added." : "Reaction removed.", ...result });
    } catch (error) { next(error); }
  });

  return router;
}
