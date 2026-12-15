// Search-engine basics: a real sitemap, robots.txt with a Sitemap line, and a rule for
// which URLs are real pages, so unknown ones can answer 404 instead of the home page.
const PUBLIC_PAGES = [
  ["/", "weekly", "1.0"],
  ["/advisors", "daily", "0.9"],
  ["/blogs", "weekly", "0.7"],
  ["/apply", "monthly", "0.8"],
  ["/privacy-policy", "yearly", "0.3"],
  ["/terms-of-advisory", "yearly", "0.3"],
  ["/security-disclosures", "yearly", "0.3"],
];
const BLOG_SLUGS = [
  "death-of-hype-advisory-ai-truth-logs",
  "cap-table-physics-anti-dilution-governance",
  "zero-knowledge-dealroom-syndicates",
  "macro-horizons-sovereign-dry-powder-2027",
];

const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));
const base = (origin) => String(origin).replace(/\/+$/, "");

export function sitemapXml(origin) {
  const root = base(origin);
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    ...PUBLIC_PAGES,
    ...BLOG_SLUGS.map((slug) => [`/blogs/${slug}`, "monthly", "0.6"]),
  ];
  const body = urls
    .map(([path, freq, prio]) => `  <url><loc>${escapeXml(root + path)}</loc><lastmod>${today}</lastmod><changefreq>${freq}</changefreq><priority>${prio}</priority></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function robotsTxt(origin) {
  return [
    "User-agent: *",
    "Disallow: /api/",
    "Disallow: /admin",
    "Disallow: /login",
    "Disallow: /reset-password",
    "Disallow: /startup/",
    "Disallow: /investor/",
    "Disallow: /advisor/",
    "",
    `Sitemap: ${base(origin)}/sitemap.xml`,
    "",
  ].join("\n");
}

const EXACT = new Set([
  "/", "/advisors", "/apply", "/blogs", "/privacy-policy", "/privacy", "/terms-of-advisory", "/terms",
  "/security-disclosures", "/security", "/login", "/forgot-password", "/reset-password", "/choose-role",
  "/payments/complete", "/verify", "/activity", "/admin", "/account/privacy",
]);
const PREFIXES = ["/blogs/", "/startup/", "/investor/", "/advisor/", "/admin/", "/advisors/", "/startups/"];

// True when the front end has a page for this path. Everything else is a 404.
export function isKnownSpaPath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return EXACT.has(path) || PREFIXES.some((p) => path.startsWith(p));
}
