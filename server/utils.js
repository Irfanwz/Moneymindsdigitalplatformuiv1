export function trimText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function isEmail(value) {
  return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function paginate(items, query) {
  if (!query.page && !query.limit) return { data: items, pagination: null };
  const page = Math.max(1, parseInt(query.page ?? "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? "20", 10) || 20));
  const total = items.length;
  const totalPages = Math.ceil(total / limit);
  const start = (page - 1) * limit;
  return {
    data: items.slice(start, start + limit),
    pagination: { page, limit, total, totalPages },
  };
}

// Profile links must be http(s) (or a scheme-less domain). Anything with another
// scheme (javascript:, data:, vbscript:...) is dropped so it can never be rendered as a link.
export function safeLink(value) {
  const text = typeof value === "string" ? value.trim().slice(0, 500) : "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https?:\/\//i.test(text)) return "";
  return text;
}

const MONEY = /^[$\u20ac\u00a3]?\s*\d[\d,]*(\.\d+)?\s*[kKmMbB]?$/;
const URLISH = /^(https?:\/\/)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d+)?(\/[^\s]*)?$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const bad = message => Object.assign(new Error(message), { status: 400 });

// Server-side limits for profile text so oversized or malformed values never reach storage.
const HANDLE = /^@?[A-Za-z0-9_]{1,30}$/;

// Server-side limits for profile text so oversized or malformed values never reach storage.
export function validateProfileFields(profile, { long = [], money = [], email = [], url = [], handle = [] } = {}) {
  const label = key => key.replace(/([A-Z])/g, " $1").toLowerCase();
  for (const [key, value] of Object.entries(profile)) {
    if (typeof value === "string") {
      if (value.length > (long.includes(key) ? 5000 : 500)) throw bad(`The ${label(key)} is too long (maximum ${long.includes(key) ? 5000 : 500} characters).`);
      if (!value) continue;
      // Amounts may carry words ('$12M Series A', '$25K-$250K'), but must contain a number and cannot be negative or markup.
      if (money.includes(key) && !(value.length <= 60 && /\d/.test(value) && !/^\s*-/.test(value) && !/[<>]/.test(value))) throw bad(`Enter a valid amount for ${label(key)} (for example 50000, $2M or $3M Seed).`);
      if (email.includes(key) && !EMAIL.test(value)) throw bad(`Enter a valid email address for ${label(key)}.`);
      if (url.includes(key) && !URLISH.test(value)) throw bad(`Enter a valid web address for ${label(key)}.`);
      // Social handles may be typed as @name, name, or a full address.
      if (handle.includes(key) && !HANDLE.test(value) && !URLISH.test(value)) throw bad(`Enter a valid ${label(key)} handle (for example @yourname) or web address.`);
    } else if (Array.isArray(value)) {
      if (value.length > 100) throw bad(`Too many entries in ${label(key)} (maximum 100).`);
      if (value.some(v => typeof v === "string" && v.length > 500)) throw bad(`An entry in ${label(key)} is too long.`);
    }
  }
  const lo = parseMoney(profile.minInvestment), hi = parseMoney(profile.maxInvestment);
  if (lo != null && hi != null && lo > hi) throw bad("The minimum investment cannot be higher than the maximum.");
  return profile;
}

function parseMoney(value) {
  if (typeof value !== "string" || !MONEY.test(value)) return null;
  const n = Number(value.replace(/[^\d.]/g, ""));
  return n * ({ k: 1e3, m: 1e6, b: 1e9 }[value.trim().slice(-1).toLowerCase()] || 1);
}
