import { safeLink, validateProfileFields } from "./utils.js";
function trimText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return [...new Set(
    value
      .map((entry) => trimText(entry))
      .filter(Boolean),
  )];
}

function normalizeTeamMembers(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((member) => ({
      name: trimText(member?.name),
      role: trimText(member?.role),
      linkedin: safeLink(member?.linkedin),
    }))
    .filter((member) => member.name || member.role || member.linkedin);
}

function normalizeBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeFoundedYear(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function buildStartupProfile(user, profile) {
  return {
    id: profile?.id ?? null,
    isVerified: profile?.isVerified === true,
    verifiedAt: profile?.verifiedAt ?? null,
    userId: user.id,
    companyName: profile?.companyName ?? "",
    companyLogo: profile?.companyLogo ?? "",
    tagline: profile?.tagline ?? "",
    industry: profile?.industry ?? "",
    foundedYear: profile?.foundedYear ? String(profile.foundedYear) : "",
    location: profile?.location ?? user.location ?? "",
    description: profile?.description ?? "",
    website: profile?.website ?? "",
    linkedin: profile?.linkedin ?? "",
    twitter: profile?.twitter ?? "",
    contactEmail: profile?.contactEmail ?? user.email,
    stage: profile?.stage ?? "",
    totalRaised: profile?.totalRaised ?? "",
    fundingGoal: profile?.fundingGoal ?? "",
    valuation: profile?.valuation ?? "",
    pitch: profile?.pitch ?? "",
    categories: profile?.categories?.length
      ? profile.categories
      : profile?.industry
        ? [profile.industry]
        : [],
    teamMembers: profile?.teamMembers ?? [],
    isPublic: profile?.isPublic ?? false,
    showContactInfo: profile?.showContactInfo ?? false,
    allowAdvisorInvitations: profile?.allowAdvisorInvitations ?? true,
    createdAt: profile?.createdAt ?? null,
    updatedAt: profile?.updatedAt ?? null,
  };
}

function normalizeStartupProfileRaw(input, user) {
  const companyName = trimText(input?.companyName);
  const industry = trimText(input?.industry);
  const description = trimText(input?.description);
  const stage = trimText(input?.stage);
  const categories = normalizeStringArray(input?.categories);

  return {
    companyName,
    ...(typeof input?.companyLogo === "string" && { companyLogo: trimText(input.companyLogo) }),
    tagline: trimText(input?.tagline),
    industry,
    foundedYear: normalizeFoundedYear(input?.foundedYear),
    location: trimText(input?.location),
    description,
    website: safeLink(input?.website),
    linkedin: safeLink(input?.linkedin),
    twitter: safeLink(input?.twitter),
    contactEmail: trimText(input?.contactEmail) || user.email,
    stage,
    totalRaised: trimText(input?.totalRaised),
    fundingGoal: trimText(input?.fundingGoal),
    valuation: trimText(input?.valuation),
    pitch: trimText(input?.pitch),
    categories: categories.length ? categories : industry ? [industry] : [],
    teamMembers: normalizeTeamMembers(input?.teamMembers),
    isPublic: normalizeBoolean(input?.isPublic, false),
    showContactInfo: normalizeBoolean(input?.showContactInfo, false),
    allowAdvisorInvitations: normalizeBoolean(input?.allowAdvisorInvitations, true),
  };
}

export function normalizeStartupProfileInput(input, user) {
  const { companyLogo, ...profile } = normalizeStartupProfileRaw(input, user);
  validateProfileFields(profile, { long: ["description","pitch","tagline"], money: ["totalRaised","fundingGoal","valuation"], email: ["contactEmail"], url: ["website","linkedin"], handle: ["twitter"] });
  return companyLogo === undefined ? profile : { ...profile, companyLogo };
}
