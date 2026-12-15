import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { verify as verifyTotp } from "otplib";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "../auth.js";
import { config, shouldSkipRateLimit } from "../config.js";
import { createAuthenticate } from "../middleware/auth.js";
import { trimText } from "../utils.js";

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skip: shouldSkipRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});

// A person's own data: download a copy, or delete the account.
export function createPrivacyRouter(store) {
  const router = Router();
  router.use(createAuthenticate(store), limiter, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

  router.get("/export", async (req, res, next) => {
    try {
      if (!store.exportUserData) return res.status(501).json({ message: "Data export is not available on this storage." });
      const data = await store.exportUserData(req.auth.userId);
      if (!data) return res.status(404).json({ message: "Account not found." });
      await store.recordAuditEvent?.({ actorId: req.auth.userId, actorName: req.currentUser.fullName, action: "privacy.export", targetId: req.auth.userId, details: {} }).catch(() => {});
      res.set("Content-Disposition", 'attachment; filename="moneyminds-my-data.json"');
      res.json(data);
    } catch (error) { next(error); }
  });

  router.post("/delete-account", async (req, res, next) => {
    try {
      if (!store.purgeUserPersonalData) return res.status(501).json({ message: "Account deletion is not available on this storage." });
      const user = req.currentUser;
      if (user.isAdmin) return res.status(403).json({ message: "Administrator accounts cannot be deleted here. Ask another super admin to remove your access first." });
      if (trimText(req.body?.confirm) !== "DELETE") return res.status(400).json({ message: 'Type DELETE to confirm.' });

      const password = String(req.body?.password ?? "");
      const ok = await verifyPassword(password, user.passwordHash || DUMMY_PASSWORD_HASH);
      if (!password || !ok) return res.status(401).json({ message: "The password is not correct." });
      if (config.twoFactorEnabled) {
        const twofa = await store.getTwoFASecret(user.id);
        if (twofa?.enabled) {
          const code = trimText(req.body?.otp);
          if (!/^\d{6}$/.test(code) || !(await verifyTotp({ token: code, secret: twofa.secret })).valid)
            return res.status(401).json({ code: "TWO_FACTOR_REQUIRED", message: "Enter the current six-digit code from your authenticator app." });
        }
      }

      const blockers = await store.accountDeletionBlockers(user.id);
      if (blockers.length) return res.status(409).json({ code: "DELETION_BLOCKED", message: blockers.join(" "), blockers });

      const name = user.fullName;
      const result = await store.purgeUserPersonalData(user.id);
      await store.deleteApplicationDocuments?.(result?.documentPaths ?? []).catch(() => console.error("Some application documents could not be removed."));
      await store.recordAuditEvent?.({ actorId: user.id, actorName: "Account holder", action: "privacy.account_deleted", targetId: user.id, details: { requestedBy: "account holder" } }).catch(() => {});
      res.clearCookie("mm_token", { httpOnly: true, secure: config.nodeEnv === "production", sameSite: "strict" });
      res.clearCookie("mm_session", { httpOnly: false, secure: config.nodeEnv === "production", sameSite: "strict" });
      res.json({ message: "Your account and personal data have been deleted. Payment and audit records are kept as the law requires." });
    } catch (error) { next(error); }
  });

  return router;
}
