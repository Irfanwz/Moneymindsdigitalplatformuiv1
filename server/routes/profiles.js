import { Router } from "express";
import { publicAdvisorProfile, publicStartupProfile } from "../profileVisibility.js";
import { sanitizeUser } from "../auth.js";
import { buildStartupProfile, normalizeStartupProfileInput } from "../startupProfiles.js";
import { buildInvestorProfile, normalizeInvestorProfileInput } from "../investorProfiles.js";
import { buildAdvisorProfile, normalizeAdvisorProfileInput } from "../advisorProfiles.js";
import { createAuthenticate, requireApprovedRole } from "../middleware/auth.js";
import { paginate, trimText } from "../utils.js";
import { visibleApplication, sendApplicationDocument } from "../applicationDocuments.js";
import { CURATED_PUBLIC_ADVISORS, CURATED_MEMBER_POOL } from "./public.js";

export function createProfilesRouter(store) {
  const router = Router();
  const authenticate = createAuthenticate(store);
  const requireStartupRole = requireApprovedRole("startup");
  const requireInvestorRole = requireApprovedRole("investor");
  const requireAdvisorRole = requireApprovedRole("advisor");

  router.get("/profile-application", authenticate, async (req, res, next) => {
    try { res.json({ application: visibleApplication(await store.getProfileApplication(req.auth.userId)) }); }
    catch (error) { next(error); }
  });
  router.get("/profile-application/documents/:documentId", authenticate, async (req, res, next) => {
    try { await sendApplicationDocument(store, req.auth.userId, req.params.documentId, res); }
    catch (error) { next(error); }
  });

  // --- Startup Profile ---
  router.get("/startup/profile", authenticate, requireStartupRole, async (req, res, next) => {
    try {
      const profile = await store.findStartupProfileByUserId(req.auth.userId);
      res.json({ profile: buildStartupProfile(req.currentUser, profile) });
    } catch (error) { next(error); }
  });

  router.put("/startup/profile", authenticate, requireStartupRole, async (req, res, next) => {
    try {
      const profileInput = normalizeStartupProfileInput(req.body, req.currentUser);
      if (profileInput.companyName.length < 2) return res.status(400).json({ message: "Company name is required." });
      if (profileInput.industry.length < 2) return res.status(400).json({ message: "Industry is required." });
      if (profileInput.description.length < 20) return res.status(400).json({ message: "Company description must be at least 20 characters." });
      if (profileInput.stage.length < 2) return res.status(400).json({ message: "Funding stage is required." });
      const savedProfile = await store.upsertStartupProfile(req.auth.userId, profileInput);
      res.json({ message: "Startup profile saved successfully.", profile: buildStartupProfile(req.currentUser, savedProfile) });
    } catch (error) { next(error); }
  });

  // --- Investor Profile ---
  // --- Saved startups: stored per investor on the server so they follow the user across devices ---
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  router.get("/investor/saved-startups", authenticate, requireInvestorRole, async (req, res, next) => {
    try { res.json({ startupIds: await store.listSavedStartups(req.auth.userId) }); } catch (error) { next(error); }
  });
  // Body { ids: [...], saved: true|false }. Also used once to import a browser-only list.
  router.put("/investor/saved-startups", authenticate, requireInvestorRole, async (req, res, next) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.filter((id) => typeof id === "string" && UUID.test(id)))] : [];
      if (!ids.length || ids.length > 200 || typeof req.body?.saved !== "boolean") return res.status(400).json({ message: "Provide up to 200 valid startup ids and saved true or false." });
      res.json({ startupIds: await store.setSavedStartups(req.auth.userId, ids, req.body.saved) });
    } catch (error) { next(error); }
  });

  router.get("/investor/profile", authenticate, requireInvestorRole, async (req, res, next) => {
    try {
      const profile = await store.findInvestorProfileByUserId(req.auth.userId);
      res.json({ profile: buildInvestorProfile(req.currentUser, profile) });
    } catch (error) { next(error); }
  });

  router.put("/investor/profile", authenticate, requireInvestorRole, async (req, res, next) => {
    try {
      const profileInput = normalizeInvestorProfileInput(req.body, req.currentUser);
      if (profileInput.investorType.length < 2) return res.status(400).json({ message: "Investor type is required." });
      const savedProfile = await store.upsertInvestorProfile(req.auth.userId, profileInput);
      res.json({ message: "Investor profile saved successfully.", profile: buildInvestorProfile(req.currentUser, savedProfile) });
    } catch (error) { next(error); }
  });

  // --- Advisor Profile ---
  router.get("/advisor/profile", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const profile = await store.findAdvisorProfileByUserId(req.auth.userId);
      res.json({ profile: buildAdvisorProfile(req.currentUser, profile) });
    } catch (error) { next(error); }
  });

  router.put("/advisor/profile", authenticate, requireAdvisorRole, async (req, res, next) => {
    try {
      const profileInput = normalizeAdvisorProfileInput(req.body, req.currentUser);
      if (profileInput.title.length < 2) return res.status(400).json({ message: "Professional title is required." });
      if (profileInput.specialization.length < 2) return res.status(400).json({ message: "Primary specialization is required." });
      const savedProfile = await store.upsertAdvisorProfile(req.auth.userId, profileInput);
      res.json({ message: "Advisor profile saved successfully.", profile: buildAdvisorProfile(req.currentUser, savedProfile) });
    } catch (error) { next(error); }
  });

  // --- Public Profiles ---
  router.get("/advisors/:userId/public-profile", authenticate, async (req, res, next) => {
    try {
      const userId = trimText(req.params.userId);
      const user = await store.findUserById(userId);
      if (!user || user.status !== "approved" || user.isSuspended || !user.approvedRoles?.includes("advisor")) return res.status(404).json({ message: "Advisor not found." });
      const profile = await store.findAdvisorProfileByUserId(userId);
      if (!profile || profile.isPublic === false) return res.status(404).json({ message: "Advisor not found." });
      res.json({ profile: publicAdvisorProfile(buildAdvisorProfile(user, profile)), name: user.fullName, location: user.location, bio: user.bio });
    } catch (error) { next(error); }
  });

  router.get("/startups/:userId/public-profile", authenticate, async (req, res, next) => {
    try {
      const userId = trimText(req.params.userId);
      const user = await store.findUserById(userId);
      if (!user || user.status !== "approved" || user.isSuspended || !user.approvedRoles?.includes("startup")) return res.status(404).json({ message: "Startup not found." });
      const profile = await store.findStartupProfileByUserId(userId);
      if (!profile || profile.isPublic === false) return res.status(404).json({ message: "Startup not found." });
      res.json({ profile: publicStartupProfile(buildStartupProfile(user, profile)), name: user.fullName, location: user.location, bio: user.bio });
    } catch (error) { next(error); }
  });

  // --- Search & Discovery ---
  router.get("/startups/search", authenticate, async (req, res, next) => {
    try {
      const industry = trimText(req.query.industry) || undefined;
      const stage = trimText(req.query.stage) || undefined;
      const query = trimText(req.query.q) || undefined;
      const startups = await store.searchStartups({ industry, stage, query });
      const { data, pagination } = paginate(startups, req.query);
      res.json({ startups: data, ...(pagination && { pagination }) });
    } catch (error) { next(error); }
  });

  router.get("/advisors/search", authenticate, async (req, res, next) => {
    try {
      const industry = trimText(req.query.industry) || undefined;
      const specialization = trimText(req.query.specialization) || undefined;
      const query = trimText(req.query.q) || undefined;
      let advisors = await store.searchAdvisors({ industry, specialization, query });

      // Merge with curated directory if database results are sparse so all advisors show
      if (req.query.source !== "database" && (!advisors || advisors.length < CURATED_PUBLIC_ADVISORS.length)) {
        let fallback = [...CURATED_PUBLIC_ADVISORS];
        if (industry) {
          fallback = fallback.filter((a) => a.industries?.some((ind) => ind.toLowerCase() === industry.toLowerCase()));
        }
        if (specialization) {
          fallback = fallback.filter((a) => a.specialization?.toLowerCase() === specialization.toLowerCase());
        }
        if (query) {
          const q = query.toLowerCase();
          fallback = fallback.filter((a) => [a.name, a.title, a.location, a.bio].join(" ").toLowerCase().includes(q));
        }
        const existingIds = new Set((advisors || []).map((a) => a.id || a.userId));
        const missing = fallback.filter((a) => !existingIds.has(a.id) && !existingIds.has(a.userId));
        advisors = [...(advisors || []), ...missing];
      }

      if (req.query.source === "database") {
        const { data, pagination } = paginate(advisors ?? [], req.query);
        return res.json({ advisors: data, ...(pagination && { pagination }) });
      }

      // Enrich with member clusters
      const enriched = advisors.map((adv, idx) => {
        const sliceStart = (idx * 3) % Math.max(1, CURATED_MEMBER_POOL.length - 4);
        const assignedMembers = CURATED_MEMBER_POOL.slice(sliceStart, sliceStart + 5);
        const membersCount = adv.clientsHelped > 0 ? adv.clientsHelped : (assignedMembers.length + 3 + (idx % 4));
        return {
          ...adv,
          membersCount,
          members: assignedMembers,
        };
      });

      const { data, pagination } = paginate(enriched, req.query);
      res.json({ advisors: data, ...(pagination && { pagination }) });
    } catch (error) { next(error); }
  });

  return router;
}
