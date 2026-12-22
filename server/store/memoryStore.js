import { randomUUID } from "node:crypto";
import { hasPredictionEvidence, predictionConflict, assertPredictionUpdate } from "./predictionIntegrity.js";
import { createAgentStore } from "./agentStore.js";
import { createAdminStore } from "./adminStore.js";
import { createCheckoutStore } from './checkoutStore.js';
import { createBillingStore } from './billingStore.js';
import { isPaymentActive } from '../billing.js';
import { createCollabStore } from "./collabStore.js";
import { createPrivacyStore } from "./privacyStore.js";
import { createApplicationStore } from './applicationStore.js';

function now() {
  return new Date().toISOString();
}

function cloneUser(user) {
  return {
    ...user,
    requestedRoles: [...user.requestedRoles],
    approvedRoles: [...user.approvedRoles],
  };
}

function cloneStartupProfile(profile) {
  return {
    ...profile,
    categories: [...profile.categories],
    teamMembers: profile.teamMembers.map((member) => ({ ...member })),
  };
}

function cloneInvestorProfile(profile) {
  return {
    ...profile,
    industries: [...profile.industries],
  };
}

function cloneAdvisorProfile(profile) {
  return {
    ...profile,
    expertiseAreas: profile.expertiseAreas.map((e) => ({ ...e })),
    certifications: profile.certifications.map((c) => ({ ...c })),
    industries: [...profile.industries],
  };
}

export function createMemoryStore(shared = {}) {
  const users = shared.users ?? [];
  const startupProfiles = shared.startupProfiles ?? [];
  const investorProfiles = shared.investorProfiles ?? [];
  const advisorProfiles = shared.advisorProfiles ?? [];
  const advisorGroups = shared.advisorGroups ?? [];
  const advisorGroupMembers = shared.advisorGroupMembers ?? [];
  const advisorSignals = shared.advisorSignals ?? [];
  const trainings = shared.trainings ?? [];
  const trainingEnrollments = shared.trainingEnrollments ?? [];
  const passwordResetTokens = shared.passwordResetTokens ?? [];
  const emailLoginOtps = shared.emailLoginOtps ?? new Map();
  const signalComments = shared.signalComments ?? [];
  const signalReactions = shared.signalReactions ?? [];
  const notifications = shared.notifications ?? [];
  const connections = shared.connections ?? [];
  const payments = shared.payments ?? [];
  const savedStartups = shared.savedStartups ?? new Map();
  const savedSet = (userId) => {
    const value = savedStartups.get(userId);
    return value instanceof Set ? value : new Set(Array.isArray(value) ? value : []);
  };
  const twoFASecrets = shared.twoFASecrets ?? [];
  const verifications = shared.verifications ?? [];
  const profileVerifications = shared.profileVerifications ?? [];
  const credibilityHistory = shared.credibilityHistory ?? [];
  const applications = shared.applications ?? new Map();
  const agentRuns = shared.agentRuns ?? new Map();
  const agentFollows = shared.agentFollows ?? new Map();
  const ledger = shared.ledger ?? [];
  const payouts = shared.payouts ?? [];
  const adminSettings = shared.adminSettings ?? {
    registrationOpen: true,
    maintenanceMode: false,
    requireBackgroundCheck: true,
  };
  const audits = shared.audits ?? [];
  const reviews = shared.reviews ?? [];
  const moderation = shared.moderation ?? [];
  const roleRequests = shared.roleRequests ?? [];
  const messages = shared.messages ?? [];
  const sessions = shared.sessions ?? [];

  const withGroupCounts = (group) => ({
    ...group,
    memberCount: advisorGroupMembers.filter((m) => m.groupId === group.id).length,
    signalCount: advisorSignals.filter((s) => s.groupId === group.id).length,
  });

  return {
    mode: "memory",
    async createEmailLoginOtp(userId, code, expiresAt) {
      const entry = { id: randomUUID(), user_id: userId, code, expires_at: expiresAt, attempts: 0, used: false };
      emailLoginOtps.set(userId, entry);
      return { ...entry };
    },
    async verifyEmailLoginOtp(userId, code) {
      const entry = emailLoginOtps.get(userId);
      if (!entry || entry.used) return { valid: false, reason: "no_otp" };
      if (new Date(entry.expires_at).getTime() <= Date.now()) {
        entry.used = true;
        return { valid: false, reason: "expired" };
      }
      if (entry.attempts >= 3) {
        entry.used = true;
        return { valid: false, reason: "max_attempts" };
      }
      if (entry.code !== code) {
        entry.attempts++;
        return { valid: false, reason: "wrong_code", attemptsLeft: 3 - entry.attempts };
      }
      entry.used = true;
      return { valid: true };
    },
    ...createApplicationStore(null, applications),
    async createProfileApplication(profile, profiles, application) {
      if (users.some(user => user.email === profile.email.toLowerCase())) throw Object.assign(new Error("An account with this email already exists."), { code: "DUPLICATE_EMAIL" });
      const timestamp = now();
      const user = { ...profile, email: profile.email.toLowerCase(), status: "pending", approvedRoles: [], isAdmin: false, adminNotes: null, rejectionReason: null, approvedAt: null, approvedBy: null, createdAt: timestamp, updatedAt: timestamp };
      const rows = Object.entries(profiles).map(([role, details]) => [role, { ...structuredClone(details), id: randomUUID(), userId: user.id, createdAt: timestamp, updatedAt: timestamp }]);
      const savedApplication = structuredClone(application);
      // All preparation completes before publishing any of the records.
      users.push(user);
      for (const [role, row] of rows) ({ startup: startupProfiles, investor: investorProfiles, advisor: advisorProfiles })[role].push(row);
      applications.set(user.id, savedApplication);
      return cloneUser(user);
    },
    ...createAgentStore(null, { rows: agentRuns, follows: agentFollows }),
    ...createCollabStore({ messages, sessions }),
    ...createPrivacyStore({ messages, sessions,  users, startupProfiles, investorProfiles, advisorProfiles, advisorGroups, advisorGroupMembers, advisorSignals, trainings, trainingEnrollments, passwordResetTokens, emailLoginOtps, signalComments, signalReactions, notifications, connections, payments, savedStartups, twoFASecrets, verifications, profileVerifications, credibilityHistory, applications, agentRuns, agentFollows, ledger, payouts }),
    ...createCheckoutStore(null,{payments,trainings,trainingEnrollments,advisorGroups,advisorGroupMembers}),
    ...createBillingStore(null,{payments,trainings,trainingEnrollments,advisorGroups,users,ledger,payouts}),
    ...createAdminStore(null, { users, payments, verifications, profileVerifications, startupProfiles, investorProfiles, advisorProfiles, advisorGroups, advisorSignals, signalComments, trainings, settings: adminSettings, audits, reviews, moderation, roleRequests }),
    async listAllSignals() { return structuredClone(advisorSignals); },

    async health() {
      return {
        mode: "memory",
        userCount: users.length,
      };
    },

    async ensureAdminAccount({ fullName, email, passwordHash }) {
      const existingUser = users.find((user) => user.email === email.toLowerCase());
      const timestamp = now();

      if (existingUser) {
        if (!existingUser.isAdmin) throw new Error("Bootstrap admin email belongs to a non-administrator account.");
        return cloneUser(existingUser);
      }

      const user = {
        id: randomUUID(),
        fullName,
        email: email.toLowerCase(),
        passwordHash,
        phone: "",
        location: "",
        bio: "Platform administrator",
        status: "approved",
        requestedRoles: [],
        approvedRoles: [],
        isAdmin: true,
        adminNotes: "Bootstrap admin account",
        rejectionReason: null,
        approvedAt: timestamp,
        approvedBy: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      users.push(user);
      return cloneUser(user);
    },

    async createUserProfile(profile) {
      const email = profile.email.toLowerCase();

      if (users.some((user) => user.email === email)) {
        const error = new Error("An account with this email already exists.");
        error.code = "DUPLICATE_EMAIL";
        throw error;
      }

      const timestamp = now();
      const user = {
        id: randomUUID(),
        fullName: profile.fullName,
        email,
        passwordHash: profile.passwordHash,
        phone: profile.phone,
        location: profile.location,
        bio: profile.bio,
        status: "pending",
        requestedRoles: profile.requestedRoles,
        approvedRoles: [],
        isAdmin: false,
        adminNotes: null,
        rejectionReason: null,
        approvedAt: null,
        approvedBy: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      users.push(user);
      return cloneUser(user);
    },

    async findUserByEmail(email) {
      const user = users.find((entry) => entry.email === email.toLowerCase());
      return user ? cloneUser(user) : null;
    },

    async findUserById(userId) {
      const user = users.find((entry) => entry.id === userId);
      return user ? cloneUser(user) : null;
    },

    async listUsers({ status, includeAdmins = false } = {}) {
      return users
        .filter((user) => includeAdmins || !user.isAdmin)
        .filter((user) => !status || user.status === status)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map(cloneUser);
    },

    async updateApproval(userId, approval) {
      const user = users.find((entry) => entry.id === userId);

      if (!user) {
        return null;
      }

      user.status = approval.status;
      user.approvedRoles = approval.status === "approved" ? approval.approvedRoles : [];
      user.adminNotes = approval.adminNotes ?? null;
      user.rejectionReason = approval.status === "rejected" ? approval.rejectionReason ?? null : null;
      user.approvedAt = approval.status === "approved" ? now() : null;
      user.approvedBy = approval.approvedBy ?? null;
      user.updatedAt = now();

      return cloneUser(user);
    },

    // --- Password Reset ---

    async createPasswordResetToken(userId, token, expiresAt) {
      const entry = {
        id: randomUUID(),
        userId,
        token,
        expiresAt,
        used: false,
        createdAt: now(),
      };
      passwordResetTokens.push(entry);
      return { ...entry };
    },

    async findPasswordResetToken(token) {
      const entry = passwordResetTokens.find((t) => t.token === token);
      return entry ? { ...entry } : null;
    },

    async markPasswordResetTokenUsed(token) {
      const entry = passwordResetTokens.find((t) => t.token === token);
      if (entry) entry.used = true;
      return true;
    },

    // Every token issued before this moment stops working (logout, suspension, forced sign-out).
    async revokeUserSessions(userId) {
      const user = users.find((u) => u.id === userId);
      if (!user) return null;
      user.tokensValidAfter = Date.now();
      return true;
    },

    async updateUserPassword(userId, passwordHash) {
      const user = users.find((u) => u.id === userId);
      if (!user) return null;
      user.passwordHash = passwordHash;
      user.updatedAt = now();
      return cloneUser(user);
    },

    async findStartupProfileByUserId(userId) {
      const profile = startupProfiles.find((entry) => entry.userId === userId);
      return profile ? cloneStartupProfile(profile) : null;
    },

    async upsertStartupProfile(userId, profileInput) {
      const timestamp = now();
      const existingProfile = startupProfiles.find((entry) => entry.userId === userId);

      if (existingProfile) {
        Object.assign(existingProfile, {
          ...profileInput,
          updatedAt: timestamp,
        });

        return cloneStartupProfile(existingProfile);
      }

      const profile = {
        id: randomUUID(),
        userId,
        ...profileInput,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      startupProfiles.push(profile);
      return cloneStartupProfile(profile);
    },

    async findInvestorProfileByUserId(userId) {
      const profile = investorProfiles.find((entry) => entry.userId === userId);
      return profile ? cloneInvestorProfile(profile) : null;
    },

    async upsertInvestorProfile(userId, profileInput) {
      const timestamp = now();
      const existingProfile = investorProfiles.find((entry) => entry.userId === userId);

      if (existingProfile) {
        Object.assign(existingProfile, {
          ...profileInput,
          updatedAt: timestamp,
        });

        return cloneInvestorProfile(existingProfile);
      }

      const profile = {
        id: randomUUID(),
        userId,
        ...profileInput,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      investorProfiles.push(profile);
      return cloneInvestorProfile(profile);
    },

    async findAdvisorProfileByUserId(userId) {
      const profile = advisorProfiles.find((entry) => entry.userId === userId);
      return profile ? cloneAdvisorProfile(profile) : null;
    },

    async upsertAdvisorProfile(userId, profileInput) {
      const timestamp = now();
      const existingProfile = advisorProfiles.find((entry) => entry.userId === userId);

      if (existingProfile) {
        Object.assign(existingProfile, {
          ...profileInput,
          updatedAt: timestamp,
        });

        return cloneAdvisorProfile(existingProfile);
      }

      const profile = {
        id: randomUUID(),
        userId,
        ...profileInput,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      advisorProfiles.push(profile);
      return cloneAdvisorProfile(profile);
    },

    // --- Search ---

    async searchStartups({ industry, stage, query } = {}) {
      const results = [];
      for (const profile of startupProfiles) {
        if (!profile.companyName) continue;
        const user = users.find((u) => u.id === profile.userId);
        if (!user || user.status !== "approved" || user.isSuspended || !user.approvedRoles.includes("startup")) continue;
        if (profile.isPublic === false) continue;

        if (industry && profile.industry?.toLowerCase() !== industry.toLowerCase()
            && !profile.categories?.some((c) => c.toLowerCase() === industry.toLowerCase())) continue;
        if (stage && profile.stage?.toLowerCase() !== stage.toLowerCase()) continue;
        if (query) {
          const q = query.toLowerCase();
          const haystack = [profile.companyName, profile.tagline, profile.description, profile.industry, ...(profile.categories || [])].join(" ").toLowerCase();
          if (!haystack.includes(q)) continue;
        }

        results.push({
          id: profile.id,
          userId: profile.userId,
          companyName: profile.companyName,
          tagline: profile.tagline ?? "",
          industry: profile.industry,
          stage: profile.stage,
          totalRaised: profile.totalRaised ?? "",
          description: profile.description ?? "",
          categories: [...(profile.categories || [])],
          location: profile.location ?? user.location ?? "",
        });
      }
      return results;
    },

    async searchAdvisors({ industry, specialization, query } = {}) {
      const results = [];
      for (const profile of advisorProfiles) {
        const user = users.find((u) => u.id === profile.userId);
        if (!user || user.status !== "approved" || user.isSuspended || !user.approvedRoles.includes("advisor")) continue;
        if (profile.isPublic === false) continue;

        if (industry && !profile.industries?.some((i) => i.toLowerCase() === industry.toLowerCase())) continue;
        if (specialization && profile.specialization?.toLowerCase() !== specialization.toLowerCase()) continue;
        if (query) {
          const q = query.toLowerCase();
          const haystack = [user.fullName, profile.title, profile.bio, profile.specialization, ...(profile.industries || []), ...(profile.expertiseAreas || []).map((e) => e.area)].join(" ").toLowerCase();
          if (!haystack.includes(q)) continue;
        }

        results.push({
          id: profile.id,
          userId: profile.userId,
          name: user.fullName,
          avatarUrl: user.avatarUrl || profile.avatarUrl || "",
          title: profile.title ?? "",
          location: user.location ?? "",
          bio: profile.bio ?? "",
          yearsExperience: profile.yearsExperience ?? null,
          clientsHelped: profile.clientsHelped ?? null,
          specialization: profile.specialization ?? "",
          typicalRate: profile.typicalRate ?? "",
          availability: profile.availability ?? "",
          industries: [...(profile.industries || [])],
          expertiseAreas: (profile.expertiseAreas || []).map((e) => ({ ...e })),
          credibilityScore: profile.credibilityScore ?? null,
          credibilityTier: profile.credibilityTier ?? null,
          // Only an admin-approved verification earns the "Verified" label (LIVE-10).
          isVerified: profile.isVerified === true,
        });
      }
      return results;
    },

    // --- Advisor Groups ---
    // Member and signal counts are counted from the records on every read. Stored counters drifted
    // from the real records (UAT LIVE-03), for example after data was imported.

    async createGroup(advisorId, groupInput) {
      const timestamp = now();
      const group = {
        id: randomUUID(),
        advisorId,
        ...groupInput,
        memberCount: 0,
        signalCount: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      advisorGroups.push(group);
      return withGroupCounts(group);
    },

    async listGroupsByAdvisor(advisorId) {
      return advisorGroups
        .filter((g) => g.advisorId === advisorId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(withGroupCounts);
    },

    async listPublicGroups() {
      return advisorGroups
        .filter((g) => !g.isPrivate)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(withGroupCounts);
    },

    async listUserMemberships(userId) {
      return advisorGroupMembers
        .filter((m) => m.userId === userId)
        .map((m) => ({ ...m }));
    },

    async findGroupById(groupId) {
      const group = advisorGroups.find((g) => g.id === groupId);
      return group ? withGroupCounts(group) : null;
    },

    async updateGroup(groupId, groupInput) {
      const group = advisorGroups.find((g) => g.id === groupId);
      if (!group) return null;
      Object.assign(group, { ...groupInput, updatedAt: now() });
      return withGroupCounts(group);
    },

    async deleteGroup(groupId) {
      const index = advisorGroups.findIndex((g) => g.id === groupId);
      if (index === -1) return false;
      if (advisorSignals.some(s => s.groupId === groupId && hasPredictionEvidence(s))) throw predictionConflict();
      advisorGroups.splice(index, 1);
      // Clean up members and signals
      for (let i = advisorGroupMembers.length - 1; i >= 0; i--) {
        if (advisorGroupMembers[i].groupId === groupId) advisorGroupMembers.splice(i, 1);
      }
      for (let i = advisorSignals.length - 1; i >= 0; i--) {
        if (advisorSignals[i].groupId === groupId) advisorSignals.splice(i, 1);
      }
      return true;
    },

    async joinGroup(groupId, userId) {
      const existing = advisorGroupMembers.find((m) => m.groupId === groupId && m.userId === userId);
      if (existing) return { ...existing };
      const member = {
        id: randomUUID(),
        groupId,
        userId,
        role: "member",
        joinedAt: now(),
      };
      advisorGroupMembers.push(member);
      const group = advisorGroups.find((g) => g.id === groupId);
      if (group) group.memberCount++;
      return { ...member };
    },

    async leaveGroup(groupId, userId) {
      const index = advisorGroupMembers.findIndex((m) => m.groupId === groupId && m.userId === userId);
      if (index === -1) return false;
      advisorGroupMembers.splice(index, 1);
      const group = advisorGroups.find((g) => g.id === groupId);
      if (group && group.memberCount > 0) group.memberCount--;
      return true;
    },

    async listGroupMembers(groupId) {
      return advisorGroupMembers
        .filter((m) => m.groupId === groupId)
        .map((m) => ({ ...m }));
    },

    async removeGroupMember(groupId, userId) {
      const index = advisorGroupMembers.findIndex((m) => m.groupId === groupId && m.userId === userId);
      if (index === -1) return false;
      advisorGroupMembers.splice(index, 1);
      const group = advisorGroups.find((g) => g.id === groupId);
      if (group && group.memberCount > 0) group.memberCount--;
      return true;
    },

    // --- Advisor Signals ---

    async createSignal(groupId, advisorId, signalInput) {
      const timestamp = now();
      const signal = {
        id: randomUUID(),
        groupId,
        advisorId,
        ...signalInput,
        // AI Sentiment fields (populated async after creation)
        sentiment: null,
        sentimentConfidence: null,
        sentimentReasoning: null,
        riskLevel: null,
        riskReasoning: null,
        actionability: null,
        actionabilityReasoning: null,
        entities: null,
        sectors: null,
        keyPoints: null,
        analyzedAt: null,
        // Prediction Accuracy fields (populated async after creation)
        predictionDirection: null,
        predictionTargetPrice: null,
        predictionTimeframe: null,
        predictionTimeframeDays: null,
        predictionCheckDate: null,
        baselinePrice: null,
        baselineFetchedAt: null,
        actualPrice: null,
        predictionAccuracy: null,
        predictionResult: null,
        predictionCheckedAt: null,
        predictionExplanation: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      advisorSignals.push(signal);
      const group = advisorGroups.find((g) => g.id === groupId);
      if (group) group.signalCount++;
      return { ...signal };
    },

    async listSignalsByGroup(groupId) {
      return advisorSignals
        .filter((s) => s.groupId === groupId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((s) => ({ ...s, tags: [...(s.tags || [])] }));
    },

    async listSignalsByAdvisor(advisorId) {
      return advisorSignals
        .filter((s) => s.advisorId === advisorId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((s) => ({ ...s, tags: [...(s.tags || [])] }));
    },

    async deleteSignal(signalId) {
      const index = advisorSignals.findIndex((s) => s.id === signalId);
      if (index === -1) return false;
      const signal = advisorSignals[index];
      if (hasPredictionEvidence(signal)) throw predictionConflict();
      advisorSignals.splice(index, 1);
      const group = advisorGroups.find((g) => g.id === signal.groupId);
      if (group && group.signalCount > 0) group.signalCount--;
      return true;
    },

    async findSignalById(signalId) {
      const signal = advisorSignals.find((s) => s.id === signalId);
      return signal ? { ...signal, tags: [...(signal.tags || [])] } : null;
    },

    async updateSignal(signalId, input) {
      const signal = advisorSignals.find((s) => s.id === signalId);
      if (!signal) return null;
      if (hasPredictionEvidence(signal)) throw predictionConflict();
      if(input.resetAnalysis) Object.assign(signal,{"sentiment": null, "sentimentConfidence": null, "sentimentReasoning": null, "riskLevel": null, "riskReasoning": null, "actionability": null, "actionabilityReasoning": null, "analyzedAt": null, "predictionTicker": null, "predictionDirection": null, "predictionTargetPrice": null, "predictionTimeframe": null, "predictionTimeframeDays": null, "predictionCheckDate": null, "baselinePrice": null, "baselineFetchedAt": null, "actualPrice": null, "predictionAccuracy": null, "predictionResult": null, "predictionCheckedAt": null, "predictionExplanation": null, "entities": [], "sectors": [], "keyPoints": []});
      Object.assign(signal, {
        postType: input.postType ?? signal.postType,
        title: input.title ?? signal.title,
        content: input.content ?? signal.content,
        signalType: input.signalType ?? signal.signalType,
        targetPrice: input.targetPrice ?? signal.targetPrice,
        timeHorizon: input.timeHorizon ?? signal.timeHorizon,
        confidenceLevel: input.confidenceLevel ?? signal.confidenceLevel,
        tags: Array.isArray(input.tags) ? [...input.tags] : signal.tags,
        notifyMembers: input.notifyMembers ?? signal.notifyMembers,
        conflictDisclosure: input.conflictDisclosure ?? signal.conflictDisclosure ?? "",
        updatedAt: new Date(Math.max(Date.now(), Date.parse(signal.updatedAt) + 1)).toISOString(),
      });
      return { ...signal, tags: [...(signal.tags || [])] };
    },

    async updateSignalSentiment(signalId, data) {
      const signal = advisorSignals.find((s) => s.id === signalId);
      if (!signal) return null;
      if (data.sentiment !== undefined) signal.sentiment = data.sentiment;
      if (data.sentimentConfidence !== undefined) signal.sentimentConfidence = data.sentimentConfidence;
      if (data.sentimentReasoning !== undefined) signal.sentimentReasoning = data.sentimentReasoning;
      if (data.riskLevel !== undefined) signal.riskLevel = data.riskLevel;
      if (data.riskReasoning !== undefined) signal.riskReasoning = data.riskReasoning;
      if (data.actionability !== undefined) signal.actionability = data.actionability;
      if (data.actionabilityReasoning !== undefined) signal.actionabilityReasoning = data.actionabilityReasoning;
      if (data.entities !== undefined) signal.entities = data.entities;
      if (data.sectors !== undefined) signal.sectors = data.sectors;
      if (data.keyPoints !== undefined) signal.keyPoints = data.keyPoints;
      if (data.analyzedAt !== undefined) signal.analyzedAt = data.analyzedAt;
      return { ...signal };
    },

    async updateSignalPrediction(signalId, data, { expectedUpdatedAt, uncheckedOnly = false, correction = false } = {}) {
      const signal = advisorSignals.find((s) => s.id === signalId);
      if (!signal) return null;
      if (expectedUpdatedAt !== undefined && signal.updatedAt !== expectedUpdatedAt) return null;
      if (uncheckedOnly && signal.predictionCheckedAt) return null;
      assertPredictionUpdate(signal, data, { correction });
      if (data.predictionConfirmedAt !== undefined) signal.predictionConfirmedAt = data.predictionConfirmedAt;
      if (data.predictionCorrectedAt !== undefined) signal.predictionCorrectedAt = data.predictionCorrectedAt;
      if (data.predictionPriceEvidence !== undefined) signal.predictionPriceEvidence = structuredClone(data.predictionPriceEvidence);
      if (data.predictionAssetType !== undefined) signal.predictionAssetType = data.predictionAssetType;
      if (data.predictionTicker !== undefined) signal.predictionTicker = data.predictionTicker;
      if (data.predictionDirection !== undefined) signal.predictionDirection = data.predictionDirection;
      if (data.predictionTargetPrice !== undefined) signal.predictionTargetPrice = data.predictionTargetPrice;
      if (data.predictionTimeframe !== undefined) signal.predictionTimeframe = data.predictionTimeframe;
      if (data.predictionTimeframeDays !== undefined) signal.predictionTimeframeDays = data.predictionTimeframeDays;
      if (data.predictionCheckDate !== undefined) signal.predictionCheckDate = data.predictionCheckDate;
      if (data.baselinePrice !== undefined) signal.baselinePrice = data.baselinePrice;
      if (data.baselineFetchedAt !== undefined) signal.baselineFetchedAt = data.baselineFetchedAt;
      if (data.actualPrice !== undefined) signal.actualPrice = data.actualPrice;
      if (data.predictionAccuracy !== undefined) signal.predictionAccuracy = data.predictionAccuracy;
      if (data.predictionResult !== undefined) signal.predictionResult = data.predictionResult;
      if (data.predictionCheckedAt !== undefined) signal.predictionCheckedAt = data.predictionCheckedAt;
      if (data.predictionExplanation !== undefined) signal.predictionExplanation = data.predictionExplanation;
      return { ...signal };
    },

    async listSignalsDueForCheck() {
      const now_ts = new Date().toISOString();
      return advisorSignals
        .filter(
          (s) =>
            s.predictionCheckDate !== null &&
            s.predictionCheckDate <= now_ts &&
            s.predictionCheckedAt === null
        )
        .map((s) => ({ ...s, tags: [...(s.tags || [])] }));
    },

    // Internal evidence read: never wrap this in display moderation.
    async listPredictionHistoryByAdvisor(advisorId) {
      return structuredClone(advisorSignals.filter(s => s.advisorId === advisorId));
    },

    // --- Signal Comments & Reactions ---

    async createComment(signalId, userId, content) {
      const comment = {
        id: randomUUID(),
        signalId,
        userId,
        content,
        createdAt: now(),
        updatedAt: now(),
      };
      signalComments.push(comment);
      return { ...comment };
    },

    async listCommentsBySignal(signalId) {
      return signalComments
        .filter((c) => c.signalId === signalId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((c) => ({ ...c }));
    },

    async deleteComment(commentId) {
      const index = signalComments.findIndex((c) => c.id === commentId);
      if (index === -1) return false;
      signalComments.splice(index, 1);
      return true;
    },

    async findCommentById(commentId) {
      const c = signalComments.find((c) => c.id === commentId);
      return c ? { ...c } : null;
    },

    async toggleReaction(signalId, userId, reaction) {
      const existing = signalReactions.find(
        (r) => r.signalId === signalId && r.userId === userId && r.reaction === reaction
      );
      if (existing) {
        const index = signalReactions.indexOf(existing);
        signalReactions.splice(index, 1);
        return { added: false };
      }
      signalReactions.push({
        id: randomUUID(),
        signalId,
        userId,
        reaction,
        createdAt: now(),
      });
      return { added: true };
    },

    async listReactionsBySignal(signalId) {
      return signalReactions
        .filter((r) => r.signalId === signalId)
        .map((r) => ({ ...r }));
    },

    // --- Trainings ---

    async createTraining(advisorId, input) {
      const timestamp = now();
      const training = { id: randomUUID(), advisorId, ...input, enrolled: 0, createdAt: timestamp, updatedAt: timestamp };
      trainings.push(training);
      return { ...training, topics: [...training.topics], targetAudience: [...training.targetAudience] };
    },

    async listTrainings() {
      return trainings
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((t) => {
          const user = users.find((u) => u.id === t.advisorId);
          return { ...t, topics: [...(t.topics ?? [])], targetAudience: [...(t.targetAudience ?? [])], instructorName: user?.fullName ?? "" };
        });
    },

    async listTrainingsByAdvisor(advisorId) {
      return trainings
        .filter((t) => t.advisorId === advisorId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((t) => ({ ...t, topics: [...(t.topics ?? [])], targetAudience: [...(t.targetAudience ?? [])] }));
    },

    async findTrainingById(trainingId) {
      const t = trainings.find((t) => t.id === trainingId);
      if (!t) return null;
      const user = users.find((u) => u.id === t.advisorId);
      return { ...t, topics: [...(t.topics ?? [])], targetAudience: [...(t.targetAudience ?? [])], instructorName: user?.fullName ?? "" };
    },

    async updateTraining(trainingId, input) {
      const t = trainings.find((t) => t.id === trainingId);
      if (!t) return null;
      Object.assign(t, { ...input, updatedAt: now() });
      return { ...t, topics: [...(t.topics ?? [])], targetAudience: [...(t.targetAudience ?? [])] };
    },

    async deleteTraining(trainingId) {
      const idx = trainings.findIndex((t) => t.id === trainingId);
      if (idx === -1) return false;
      trainings.splice(idx, 1);
      for (let i = trainingEnrollments.length - 1; i >= 0; i--) {
        if (trainingEnrollments[i].trainingId === trainingId) trainingEnrollments.splice(i, 1);
      }
      return true;
    },

    async enrollInTraining(trainingId, userId) {
      const existing = trainingEnrollments.find((e) => e.trainingId === trainingId && e.userId === userId);
      if (existing) return { ...existing };
      const enrollment = { id: randomUUID(), trainingId, userId, progress: 0, enrolledAt: now() };
      trainingEnrollments.push(enrollment);
      const t = trainings.find((t) => t.id === trainingId);
      if (t) t.enrolled++;
      return { ...enrollment };
    },

    async unenrollFromTraining(trainingId, userId) {
      const idx = trainingEnrollments.findIndex((e) => e.trainingId === trainingId && e.userId === userId);
      if (idx === -1) return false;
      trainingEnrollments.splice(idx, 1);
      const t = trainings.find((t) => t.id === trainingId);
      if (t && t.enrolled > 0) t.enrolled--;
      return true;
    },

    async listEnrollmentsByUser(userId) {
      return trainingEnrollments
        .filter((e) => e.userId === userId)
        .map((e) => ({ ...e }));
    },

    async listEnrollmentsByTraining(trainingId) {
      return trainingEnrollments
        .filter((e) => e.trainingId === trainingId)
        .map((e) => ({ ...e }));
    },

    async updateEnrollmentProgress(trainingId, userId, progress) {
      const e = trainingEnrollments.find((e) => e.trainingId === trainingId && e.userId === userId);
      if (!e) return null;
      e.progress = progress;
      return { ...e };
    },

    // --- Notifications ---

    async createNotification(userId, { title, message, type }) {
      const notification = {
        id: randomUUID(),
        userId,
        title,
        message: message || "",
        type: type || "info",
        read: false,
        createdAt: now(),
      };
      notifications.push(notification);
      return { ...notification };
    },

    async listNotificationsByUser(userId) {
      return notifications
        .filter((n) => n.userId === userId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 50)
        .map((n) => ({ ...n }));
    },

    async markNotificationRead(notificationId, userId) {
      const n = notifications.find((n) => n.id === notificationId && n.userId === userId);
      if (!n) return null;
      n.read = true;
      return { ...n };
    },

    async markAllNotificationsRead(userId) {
      notifications.filter((n) => n.userId === userId).forEach((n) => { n.read = true; });
    },

    // --- Connections ---

    async createConnection(fromUserId, toUserId, message) {
      const existing = connections.find(
        (c) => (c.fromUserId === fromUserId && c.toUserId === toUserId) ||
               (c.fromUserId === toUserId && c.toUserId === fromUserId)
      );
      if (existing) return existing;

      const connection = {
        id: randomUUID(),
        fromUserId,
        toUserId,
        message: message || "",
        status: "pending",
        createdAt: now(),
        updatedAt: now(),
      };
      connections.push(connection);
      return { ...connection };
    },

    async updateConnectionStatus(connectionId, status) {
      const c = connections.find((c) => c.id === connectionId);
      if (!c) return null;
      c.status = status;
      c.updatedAt = now();
      return { ...c };
    },

    async listConnectionsByUser(userId) {
      return connections
        .filter((c) => c.fromUserId === userId || c.toUserId === userId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((c) => ({ ...c }));
    },

    async findConnectionById(connectionId) {
      const c = connections.find((c) => c.id === connectionId);
      return c ? { ...c } : null;
    },

    // --- Payments ---

    async createPayment(userId, { itemType, itemId, amount, currency, paymentMethod }) {
      const payment = {
        id: randomUUID(),
        userId,
        itemType,
        itemId,
        amount: parseFloat(amount) || 0,
        currency: currency || "USD",
        status: "pending",
        paymentMethod: paymentMethod || "card",
        transactionRef: null,
        createdAt: now(),
        updatedAt: now(),
      };
      payments.push(payment);
      return { ...payment };
    },

    async completePayment(paymentId, transactionRef) {
      const p = payments.find((p) => p.id === paymentId);
      if (!p) return null;
      p.status = "completed";
      p.transactionRef = transactionRef || `TXN-${Date.now()}`;
      p.updatedAt = now();
      return { ...p };
    },

    async findPaymentById(paymentId) {
      const p = payments.find((p) => p.id === paymentId);
      return p ? { ...p } : null;
    },

    async listPaymentsByUser(userId) {
      return payments
        .filter((p) => p.userId === userId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((p) => ({ ...p }));
    },

    async hasActivePayment(userId, itemType, itemId) {
      return payments.some((p) => p.userId === userId && p.itemType === itemType && p.itemId === itemId && isPaymentActive(p));
    },

    // --- Saved startups (investor watchlist) ---
    // Older stored data may hold an array or an empty object instead of a Set (LIVE-11).
    async listSavedStartups(userId) {
      return [...savedSet(userId)];
    },
    async setSavedStartups(userId, ids, saved) {
      const set = savedSet(userId);
      for (const id of ids) saved ? set.add(id) : set.delete(id);
      savedStartups.set(userId, set);
      return [...set];
    },

    // --- 2FA ---
    async setTwoFASecret(userId, secret, enabled) {
      const existing = twoFASecrets.findIndex((t) => t.userId === userId);
      const entry = { userId, secret, enabled, updatedAt: now() };
      if (existing >= 0) {
        twoFASecrets[existing] = entry;
      } else {
        twoFASecrets.push(entry);
      }
      return { ...entry };
    },

    async getTwoFASecret(userId) {
      const entry = twoFASecrets.find((t) => t.userId === userId);
      return entry ? { ...entry } : null;
    },

    async removeTwoFASecret(userId) {
      const idx = twoFASecrets.findIndex((t) => t.userId === userId);
      if (idx >= 0) twoFASecrets.splice(idx, 1);
    },

    // --- AI Verifications ---

    async createVerification(userId) {
      const existing = verifications.find((v) => v.userId === userId);
      if (existing) {
        existing.status = "running";
        existing.recommendation = null;
        existing.confidence = null;
        existing.credibilityScore = null;
        existing.summary = null;
        existing.findings = null;
        existing.reportMarkdown = null;
        existing.sources = [];
        existing.redFlags = [];
        existing.searchQueriesRun = 0;
        existing.completedAt = null;
        return { ...existing };
      }
      const verification = {
        id: randomUUID(),
        userId,
        status: "running",
        recommendation: null,
        confidence: null,
        credibilityScore: null,
        summary: null,
        findings: null,
        reportMarkdown: null,
        sources: [],
        redFlags: [],
        searchQueriesRun: 0,
        createdAt: now(),
        completedAt: null,
      };
      verifications.push(verification);
      return { ...verification };
    },

    async updateVerification(userId, data) {
      const v = verifications.find((v) => v.userId === userId);
      if (!v) return null;
      Object.assign(v, {
        ...data,
        completedAt: data.status === "complete" ? now() : v.completedAt,
      });
      return { ...v };
    },

    async findVerification(userId) {
      const v = verifications.find((v) => v.userId === userId);
      return v ? { ...v } : null;
    },

    async listVerificationStatuses() {
      return verifications.map(({userId,status,recommendation,completedAt})=>({userId,status,recommendation,completedAt}));
    },

    async listVerifications({ status, recommendation } = {}) {
      return verifications
        .filter((v) => !status || v.status === status)
        .filter((v) => !recommendation || v.recommendation === recommendation)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((v) => ({ ...v }));
    },

    async getVerificationSummary() {
      return {
        total: verifications.length,
        running: verifications.filter((v) => v.status === "running").length,
        complete: verifications.filter((v) => v.status === "complete").length,
        failed: verifications.filter((v) => v.status === "failed").length,
        skipped: verifications.filter((v) => v.status === "skipped").length,
        accept: verifications.filter((v) => v.recommendation === "accept").length,
        review: verifications.filter((v) => v.recommendation === "review").length,
        reject: verifications.filter((v) => v.recommendation === "reject").length,
      };
    },

    // --- Profile Verifications (AI-Verified Profiles) ---

    async createProfileVerification({ userId, docType, docUrl, claimToVerify, status }) {
      const record = {
        id: randomUUID(),
        userId,
        docType,
        docUrl,
        claimToVerify,
        status: status || "pending",
        aiConfidence: null,
        aiReasoning: null,
        aiExtracted: null,
        reviewedBy: null,
        reviewedAt: null,
        adminNote: null,
        createdAt: now(),
        updatedAt: now(),
      };
      profileVerifications.push(record);
      return { ...record };
    },

    async getProfileVerification(id) {
      const r = profileVerifications.find((r) => r.id === id);
      return r ? { ...r } : null;
    },

    async updateProfileVerification(id, data) {
      const r = profileVerifications.find((r) => r.id === id);
      if (!r) return null;
      Object.assign(r, { ...data, updatedAt: now() });
      return { ...r };
    },

    async listProfileVerifications({ userId, status } = {}) {
      return profileVerifications
        .filter((r) => !userId || r.userId === userId)
        .filter((r) => !status || r.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => ({ ...r }));
    },

    async setProfileVerified(userId, verificationId) {
      const ts = now();
      for (const list of [advisorProfiles, startupProfiles, investorProfiles]) {
        const p = list.find((p) => p.userId === userId);
        if (p) {
          p.isVerified = true;
          p.verifiedAt = ts;
          p.verificationId = verificationId;
        }
      }
    },

    // --- Credibility Score ---

    async updateAdvisorCredibility(advisorId, { credibilityScore, credibilityTier, credibilityUpdatedAt }) {
      const profile = advisorProfiles.find((p) => p.userId === advisorId);
      if (!profile) return null;
      profile.credibilityScore = credibilityScore;
      profile.credibilityTier = credibilityTier;
      profile.credibilityUpdatedAt = credibilityUpdatedAt;
      return cloneAdvisorProfile(profile);
    },

    async addCredibilityHistory(advisorId, { score, tier, totalPredictions, breakdown }) {
      credibilityHistory.push({
        id: randomUUID(),
        advisorId,
        score,
        tier,
        totalPredictions,
        breakdown: { ...breakdown },
        recordedAt: now(),
      });
    },

    async getCredibilityHistory(advisorId, limit = 90) {
      return credibilityHistory
        .filter((h) => h.advisorId === advisorId)
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, limit)
        .map((h) => ({ ...h, breakdown: { ...h.breakdown } }));
    },

    async listAdvisorIds() {
      return advisorProfiles.map((p) => p.userId);
    },
  };
}
