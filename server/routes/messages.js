import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { createAuthenticate } from "../middleware/auth.js";
import { shouldSkipRateLimit } from "../config.js";
import { trimText } from "../utils.js";
import { isDeletedAccount } from "../internalAccounts.js";

const sendLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  skip: shouldSkipRateLimit,
  keyGenerator: (req) => req.auth?.userId || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: { message: "You are sending messages too quickly. Please slow down." },
});
const bodySchema = z.object({ body: z.string().trim().min(1, "Write a message first.").max(2000, "Messages can be up to 2,000 characters.") });

// Direct messages. Only between two people whose connection has been accepted.
export function createMessagesRouter(store) {
  const router = Router();
  router.use(createAuthenticate(store), (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

  async function openConversation(req, res) {
    const connection = await store.findConnectionById(trimText(req.params.connectionId));
    const me = req.auth.userId;
    if (!connection || (connection.fromUserId !== me && connection.toUserId !== me)) { res.status(404).json({ message: "Conversation not found." }); return null; }
    if (connection.status !== "accepted") { res.status(403).json({ message: "You can message people once your connection is accepted." }); return null; }
    const otherId = connection.fromUserId === me ? connection.toUserId : connection.fromUserId;
    const other = await store.findUserById(otherId);
    return { connection, other, otherId };
  }

  router.get("/conversations", async (req, res, next) => {
    try {
      const me = req.auth.userId;
      const accepted = (await store.listConnectionsByUser(me)).filter((c) => c.status === "accepted");
      const conversations = await Promise.all(accepted.map(async (c) => {
        const otherId = c.fromUserId === me ? c.toUserId : c.fromUserId;
        const other = await store.findUserById(otherId);
        const msgs = await store.listMessages(c.id, { limit: 200 });
        const last = msgs[msgs.length - 1] || null;
        return {
          connectionId: c.id, otherUserId: otherId, otherUserName: other && !isDeletedAccount(other) ? other.fullName : "Former member",
          lastMessage: last ? { body: last.body.slice(0, 140), at: last.createdAt, fromMe: last.fromUserId === me } : null,
          unread: msgs.filter((m) => m.toUserId === me && !m.readAt).length,
        };
      }));
      conversations.sort((a, b) => (b.lastMessage?.at || "").localeCompare(a.lastMessage?.at || ""));
      res.json({ conversations });
    } catch (error) { next(error); }
  });

  router.get("/:connectionId", async (req, res, next) => {
    try {
      const convo = await openConversation(req, res);
      if (!convo) return;
      await store.markMessagesRead(convo.connection.id, req.auth.userId);
      const messages = await store.listMessages(convo.connection.id, { limit: 200 });
      res.json({ otherUserName: convo.other && !isDeletedAccount(convo.other) ? convo.other.fullName : "Former member", messages: messages.map((m) => ({ id: m.id, body: m.body, createdAt: m.createdAt, fromMe: m.fromUserId === req.auth.userId })) });
    } catch (error) { next(error); }
  });

  router.post("/:connectionId", sendLimiter, async (req, res, next) => {
    try {
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues?.[0]?.message || "Invalid message." });
      const convo = await openConversation(req, res);
      if (!convo) return;
      if (!convo.other || isDeletedAccount(convo.other) || convo.other.isSuspended || (!convo.other.isAdmin && convo.other.status !== "approved"))
        return res.status(409).json({ message: "This person can no longer receive messages." });

      // Only notify when they have nothing unread from you, so a burst of messages is one notification.
      const before = await store.listMessages(convo.connection.id, { limit: 200 });
      const alreadyUnread = before.some((m) => m.fromUserId === req.auth.userId && !m.readAt);
      const message = await store.createMessage({ connectionId: convo.connection.id, fromUserId: req.auth.userId, toUserId: convo.otherId, body: parsed.data.body });
      if (!alreadyUnread) {
        await store.createNotification(convo.otherId, { title: "New message", message: `${req.currentUser.fullName} sent you a message.`, type: "info" }).catch(() => {});
      }
      res.status(201).json({ message: { id: message.id, body: message.body, createdAt: message.createdAt, fromMe: true } });
    } catch (error) { next(error); }
  });

  return router;
}
