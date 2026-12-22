import { randomUUID } from "node:crypto";

// Personal-data export and deletion for one user (PIPEDA access and erasure rights).
// Payments, the billing ledger, payouts and the admin audit log are kept: they are financial
// and legal records, so they stay, linked only to an anonymised account.
export function createPrivacyStore(d) {
  const mine = (rows, userId, ...fields) => rows.filter((r) => fields.some((f) => r[f] === userId));
  const dropWhere = (rows, test) => { for (let i = rows.length - 1; i >= 0; i--) if (test(rows[i])) rows.splice(i, 1); };

  return {
    // Everything we hold about the person, without secrets (password hash, 2FA secret, tokens).
    async exportUserData(userId) {
      const user = d.users.find((u) => u.id === userId);
      if (!user) return null;
      const { passwordHash, tokensValidAfter, ...account } = user;
      const application = d.applications.get(userId) || null;
      return structuredClone({
        account,
        application: application && { ...application, documents: (application.documents || []).map(({ path, ...doc }) => doc) },
        profiles: {
          startup: mine(d.startupProfiles, userId, "userId"),
          investor: mine(d.investorProfiles, userId, "userId"),
          advisor: mine(d.advisorProfiles, userId, "userId"),
        },
        groupMemberships: mine(d.advisorGroupMembers, userId, "userId"),
        groupsOwned: mine(d.advisorGroups, userId, "advisorId"),
        signalsPosted: mine(d.advisorSignals, userId, "advisorId"),
        comments: mine(d.signalComments, userId, "userId"),
        reactions: mine(d.signalReactions, userId, "userId"),
        trainingsCreated: mine(d.trainings, userId, "advisorId"),
        trainingEnrollments: mine(d.trainingEnrollments, userId, "userId"),
        connections: mine(d.connections, userId, "fromUserId", "toUserId"),
        messages: mine(d.messages, userId, "fromUserId", "toUserId"),
        sessions: mine(d.sessions, userId, "advisorId", "requesterId"),
        notifications: mine(d.notifications, userId, "userId"),
        savedStartups: (() => { const v = d.savedStartups.get(userId); return v instanceof Set || Array.isArray(v) ? [...v] : []; })(),
        payments: mine(d.payments, userId, "userId"),
        ledger: mine(d.ledger, userId, "userId", "advisorId"),
        payouts: mine(d.payouts, userId, "advisorId", "userId"),
        verificationReports: mine(d.verifications, userId, "userId"),
        documentVerifications: mine(d.profileVerifications, userId, "userId").map(({ docUrl, ...rest }) => rest),
        credibilityHistory: mine(d.credibilityHistory, userId, "advisorId"),
        exportedAt: new Date().toISOString(),
        keptAfterDeletion: "Payments, the billing ledger, payouts and the administrator audit log are kept as financial and legal records.",
      });
    },

    // What stops a self-service deletion (other people depend on it).
    async accountDeletionBlockers(userId) {
      const blockers = [];
      if (d.advisorGroups.some((g) => g.advisorId === userId)) blockers.push("You own advisory groups. Delete them first, or ask an administrator to transfer them.");
      if (d.trainings.some((t) => t.advisorId === userId)) blockers.push("You have published trainings. Delete them first.");
      return blockers;
    },

    async purgeUserPersonalData(userId) {
      const user = d.users.find((u) => u.id === userId);
      if (!user) return null;
      const docPaths = (d.applications.get(userId)?.documents || []).map((doc) => doc.path).filter(Boolean);
      for (const rows of [d.startupProfiles, d.investorProfiles, d.advisorProfiles]) dropWhere(rows, (r) => r.userId === userId);
      dropWhere(d.advisorGroupMembers, (r) => r.userId === userId);
      dropWhere(d.advisorSignals, (r) => r.advisorId === userId);
      dropWhere(d.signalComments, (r) => r.userId === userId);
      dropWhere(d.signalReactions, (r) => r.userId === userId);
      dropWhere(d.trainingEnrollments, (r) => r.userId === userId);
      dropWhere(d.passwordResetTokens, (r) => r.userId === userId);
      dropWhere(d.twoFASecrets, (r) => r.userId === userId);
      dropWhere(d.notifications, (r) => r.userId === userId);
      dropWhere(d.connections, (r) => r.fromUserId === userId || r.toUserId === userId);
      dropWhere(d.messages, (r) => r.fromUserId === userId || r.toUserId === userId);
      dropWhere(d.sessions, (r) => r.advisorId === userId || r.requesterId === userId);
      dropWhere(d.verifications, (r) => r.userId === userId);
      dropWhere(d.profileVerifications, (r) => r.userId === userId);
      dropWhere(d.credibilityHistory, (r) => r.advisorId === userId);
      d.savedStartups.delete(userId);
      d.emailLoginOtps.delete(userId);
      d.applications.delete(userId);
      d.agentFollows.delete(userId);
      for (const [key, run] of [...d.agentRuns.entries()]) if ((run?.userId ?? run?.value?.userId) === userId) d.agentRuns.delete(key);
      // Keep the account row so kept financial records still point at something, but with no personal details.
      const now = new Date().toISOString();
      Object.assign(user, {
        fullName: "Deleted user", email: `deleted-${user.id}@deleted.invalid`, phone: null, location: null, bio: null,
        passwordHash: `deleted-${randomUUID()}`, status: "rejected", approvedRoles: [], requestedRoles: [], adminNotes: null,
        rejectionReason: "Account deleted at the user's request.", isSuspended: true, suspensionReason: "Account deleted.",
        suspendedAt: now, deletedAt: now, tokensValidAfter: Date.now(), updatedAt: now,
      });
      return { documentPaths: docPaths };
    },
  };
}
