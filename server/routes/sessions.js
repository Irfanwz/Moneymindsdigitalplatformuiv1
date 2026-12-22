import { Router } from "express";
import { z } from "zod";
import { createAuthenticate } from "../middleware/auth.js";
import { trimText } from "../utils.js";
import { isDeletedAccount } from "../internalAccounts.js";

const MIN_NOTICE_MS = 60 * 60 * 1000;          // at least one hour ahead
const MAX_AHEAD_MS = 90 * 24 * 60 * 60 * 1000; // at most 90 days ahead
const MAX_OPEN_PER_PAIR = 3;

const createSchema = z.object({
  advisorId: z.string().min(1, "Choose an advisor."),
  startsAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Choose a valid date and time."),
  durationMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)], { message: "Choose 30, 45 or 60 minutes." }),
  topic: z.string().trim().min(5, "Describe what you would like to discuss (at least 5 characters).").max(500, "Keep the topic under 500 characters."),
});
const actionSchema = z.object({
  action: z.enum(["accept", "decline", "cancel"], { message: "Action must be accept, decline or cancel." }),
  note: z.string().trim().max(500).optional().default(""),
});

const endsAt = (s) => Date.parse(s.startsAt) + s.durationMinutes * 60_000;
const overlaps = (a, b) => Date.parse(a.startsAt) < endsAt(b) && Date.parse(b.startsAt) < endsAt(a);
// "completed" is derived: an accepted session whose time has passed.
const present = (s, now = Date.now()) => ({ ...s, status: s.status === "accepted" && endsAt(s) < now ? "completed" : s.status });

// Free advisory session requests: ask, the advisor accepts or declines, either side can cancel.
export function createSessionsRouter(store) {
  const router = Router();
  router.use(createAuthenticate(store), (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

  const nameOf = async (id) => { const u = await store.findUserById(id); return u && !isDeletedAccount(u) ? u.fullName : "Former member"; };
  const tell = (userId, title, message, type = "info") => store.createNotification(userId, { title, message, type }).catch(() => {});

  router.get("/", async (req, res, next) => {
    try {
      const rows = await store.listSessionsForUser(req.auth.userId);
      const sessions = await Promise.all(rows.map(async (s) => ({
        ...present(s),
        advisorName: await nameOf(s.advisorId), requesterName: await nameOf(s.requesterId),
        role: s.advisorId === req.auth.userId ? "advisor" : "requester",
      })));
      res.json({ sessions });
    } catch (error) { next(error); }
  });

  router.post("/", async (req, res, next) => {
    try {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues?.[0]?.message || "Invalid request." });
      const { advisorId, startsAt, durationMinutes, topic } = parsed.data;
      const me = req.auth.userId;
      if (req.currentUser.isAdmin) return res.status(403).json({ message: "Administrators cannot request sessions." });
      if (advisorId === me) return res.status(400).json({ message: "You cannot book a session with yourself." });
      const advisor = await store.findUserById(advisorId);
      if (!advisor || isDeletedAccount(advisor) || advisor.isSuspended || advisor.status !== "approved" || !advisor.approvedRoles?.includes("advisor"))
        return res.status(404).json({ message: "That advisor is not available." });

      const start = Date.parse(startsAt);
      if (start < Date.now() + MIN_NOTICE_MS) return res.status(400).json({ message: "Choose a time at least one hour from now." });
      if (start > Date.now() + MAX_AHEAD_MS) return res.status(400).json({ message: "Choose a time within the next 90 days." });

      const theirs = (await store.listSessionsForAdvisor(advisorId)).filter((s) => s.requesterId === me && s.status === "requested");
      if (theirs.length >= MAX_OPEN_PER_PAIR) return res.status(429).json({ message: "You already have several open requests with this advisor. Wait for a reply first." });

      const session = await store.createSession({ advisorId, requesterId: me, startsAt: new Date(start).toISOString(), durationMinutes, topic });
      await tell(advisorId, "New session request", `${req.currentUser.fullName} asked for a ${durationMinutes}-minute session.`);
      res.status(201).json({ message: "Session requested. You will be notified when the advisor replies.", session: present(session) });
    } catch (error) { next(error); }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const parsed = actionSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues?.[0]?.message || "Invalid request." });
      const { action, note } = parsed.data;
      const me = req.auth.userId;
      const session = await store.findSession(trimText(req.params.id));
      if (!session || (session.advisorId !== me && session.requesterId !== me)) return res.status(404).json({ message: "Session not found." });
      const isAdvisor = session.advisorId === me;
      const other = isAdvisor ? session.requesterId : session.advisorId;
      const label = req.currentUser.fullName;

      if (action === "accept" || action === "decline") {
        if (!isAdvisor) return res.status(403).json({ message: "Only the advisor can accept or decline a request." });
        if (session.status !== "requested") return res.status(409).json({ message: "This request has already been answered." });
        if (Date.parse(session.startsAt) < Date.now()) return res.status(409).json({ message: "This time has already passed." });
        if (action === "accept") {
          const clash = (await store.listSessionsForAdvisor(me)).some((s) => s.id !== session.id && s.status === "accepted" && overlaps(s, session));
          if (clash) return res.status(409).json({ message: "You already have an accepted session at that time." });
        }
        const updated = await store.updateSession(session.id, { status: action === "accept" ? "accepted" : "declined", responseNote: note });
        await tell(other, action === "accept" ? "Session accepted" : "Session declined", `${label} ${action === "accept" ? "accepted" : "declined"} your session request.${note ? ` Note: ${note}` : ""}`, action === "accept" ? "success" : "info");
        return res.json({ message: action === "accept" ? "Session accepted." : "Session declined.", session: present(updated) });
      }

      // cancel: either side, while it is still requested or accepted and has not started
      if (!["requested", "accepted"].includes(session.status)) return res.status(409).json({ message: "This session can no longer be cancelled." });
      if (Date.parse(session.startsAt) < Date.now()) return res.status(409).json({ message: "This session has already started." });
      const updated = await store.updateSession(session.id, { status: "cancelled", responseNote: note });
      await tell(other, "Session cancelled", `${label} cancelled the session.${note ? ` Note: ${note}` : ""}`);
      res.json({ message: "Session cancelled.", session: present(updated) });
    } catch (error) { next(error); }
  });

  return router;
}
