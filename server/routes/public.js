import { Router } from "express";
import { extractBearerToken, passwordVersion, verifyToken } from "../auth.js";
import { internalUserIds, isInternalUser } from "../internalAccounts.js";

const CACHE_TTL = 5 * 60 * 1000;
let marketCache = { data: null, fetchedAt: 0 };

export function createPublicRouter(store) {
  const router = Router();

  router.get("/market", async (_req, res, next) => {
    try {
      if (marketCache.data && Date.now() - marketCache.fetchedAt < CACHE_TTL) {
        return res.json(marketCache.data);
      }

      // When the price provider is down or slow, show the last prices we had, or say it is unavailable.
      // An unreachable provider used to surface as a server error (HTTP 500) on every page view.
      const unavailable = () => marketCache.data
        ? res.json({ ...marketCache.data, source: "cached" })
        : res.status(502).json({ message: "Market data is unavailable right now." });
      let priceRes, chartRes;
      try {
        [priceRes, chartRes] = await Promise.all([
          fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true", { signal: AbortSignal.timeout(8000) }),
          fetch("https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=1", { signal: AbortSignal.timeout(8000) }),
        ]);
      } catch {
        return unavailable();
      }

      if (!priceRes.ok || !chartRes.ok) return unavailable();

      let prices, chart;
      try {
        [prices, chart] = await Promise.all([priceRes.json(), chartRes.json()]);
      } catch {
        return unavailable();
      }

      const chartData = (chart.prices || [])
        .filter((_, i) => i % 3 === 0)
        .slice(0, 24)
        .map((point) => ({
          time: new Date(point[0]).toLocaleTimeString("en-US", { hour: "numeric", hour12: true }),
          btc: Math.round(point[1]),
        }));

      // A missing quote is reported as unavailable (null), never as a price of 0.
      const quote = (coin) => ({
        usd: Number.isFinite(coin?.usd) ? coin.usd : null,
        change: Number.isFinite(coin?.usd_24h_change) ? coin.usd_24h_change : null,
        vol: Number.isFinite(coin?.usd_24h_vol) ? coin.usd_24h_vol : null,
        cap: Number.isFinite(coin?.usd_market_cap) ? coin.usd_market_cap : null,
      });
      const money = (q) => q.usd === null ? "Unavailable" : `$${q.usd.toLocaleString()}`;
      const pct = (v) => v === null ? "n/a" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
      const btc = quote(prices.bitcoin), eth = quote(prices.ethereum), sol = quote(prices.solana);

      const result = {
        stats: [
          { label: "Bitcoin", value: money(btc), change: pct(btc.change), available: btc.usd !== null },
          { label: "Ethereum", value: money(eth), change: pct(eth.change), available: eth.usd !== null },
          { label: "24h Volume", value: btc.vol === null ? "Unavailable" : `$${(btc.vol / 1e9).toFixed(1)}B`, change: pct(btc.change), available: btc.vol !== null },
          { label: "Solana", value: money(sol), change: pct(sol.change), available: sol.usd !== null },
        ],
        cryptoChart: chartData,
        prices: {
          btc: btc.usd, eth: eth.usd, sol: sol.usd,
          btcChange: btc.change, ethChange: eth.change, solChange: sol.change,
          btcMarketCap: btc.cap,
        },
        source: "live",
      };

      marketCache = { data: result, fetchedAt: Date.now() };
      res.json(result);
    } catch (error) { next(error); }
  });

  router.get("/stats", async (_req, res, next) => {
    try {
      const allUsers = await store.listUsers({});
      // Internal accounts are never counted publicly.
      const approved = allUsers.filter((u) => (u.status === "approved" || u.isAdmin) && !isInternalUser(u));
      const internalIds = new Set(allUsers.filter(isInternalUser).map((u) => u.id));
      
      const realTotal = approved.length;
      const realStartups = approved.filter((u) => u.approvedRoles?.includes("startup")).length;
      const realInvestors = approved.filter((u) => u.approvedRoles?.includes("investor")).length;
      const realAdvisors = approved.filter((u) => u.approvedRoles?.includes("advisor")).length;

      // Query signals / predictions from store if available
      let signalsCount = 0;
      try {
        if (typeof store.listPredictions === "function") {
          const preds = await store.listPredictions({});
          signalsCount = preds.length;
        } else if (typeof store.listSignals === "function") {
          const sigs = await store.listSignals({});
          signalsCount = sigs.length;
        }
      } catch {}

      // Only real, approved records are counted. Accuracy comes from signals that were actually checked.
      let verifiedAccuracy = null;
      try {
        const sigs = typeof store.listAllSignals === "function" ? await store.listAllSignals() : [];
        // A result only counts when the checker actually compared it with a market price (LIVE-02).
        const checked = sigs.filter((x) => !internalIds.has(x.advisorId) && x.predictionCheckedAt && ["correct", "partial", "incorrect"].includes(x.predictionResult));
        if (checked.length >= 10) {
          const hits = checked.filter((x) => x.predictionResult === "correct").length;
          verifiedAccuracy = `${((hits / checked.length) * 100).toFixed(1)}%`;
        }
      } catch {}

      res.json({
        totalUsers: realTotal,
        startups: realStartups,
        investors: realInvestors,
        advisors: realAdvisors,
        signalsCount,
        verifiedAccuracy,
      });
    } catch (error) { next(error); }
  });

  router.get("/startups", async (_req, res, next) => {
    try {
      let dbStartups = [];
      if (typeof store.searchStartups === "function") {
        try {
          dbStartups = await store.searchStartups({});
        } catch {}
      }
      const hiddenStartupOwners = await internalUserIds(store);
      dbStartups = dbStartups.filter((s) => !hiddenStartupOwners.has(s.userId));

      // Check all approved users who have startup role
      try {
        if (typeof store.listUsers === "function") {
          const allApproved = await store.listUsers({ status: "approved" });
          for (const u of allApproved) {
            if (u.approvedRoles?.includes("startup") && !isInternalUser(u)) {
              const already = dbStartups.some((s) => (s.userId && s.userId === u.id) || s.id === u.id);
              if (!already) {
                let sProfile = null;
                try {
                  sProfile = await store.findStartupProfileByUserId(u.id);
                } catch {}
                // A startup that chose to hide its profile stays hidden.
                if (sProfile?.isPublic === false) continue;
                dbStartups.unshift({
                  id: sProfile?.id || `user-startup-${u.id}`,
                  userId: u.id,
                  companyName: sProfile?.companyName || u.companyName || u.fullName,
                  industry: sProfile?.industry || "",
                  stage: sProfile?.stage || "",
                  tagline: sProfile?.tagline || "",
                  location: sProfile?.location || u.location || "",
                  totalRaised: sProfile?.totalRaised || "",
                  metrics: "",
                  seeking: "",
                });
              }
            }
          }
        }
      } catch {}

      // Map dynamic startups to card fan structure
      const PALETTE = [
        { colorClass: "c1", colorHex: "#06b6d4", sparkline: "M0,28 L15,22 L30,25 L45,18 L60,20 L75,12 L90,8 L105,4 L120,2" },
        { colorClass: "c2", colorHex: "#10b981", sparkline: "M0,30 L15,27 L30,22 L45,24 L60,16 L75,18 L90,10 L105,6 L120,3" },
        { colorClass: "c3", colorHex: "#3b82f6", sparkline: "M0,26 L15,24 L30,26 L45,19 L60,15 L75,12 L90,9 L105,7 L120,2" },
        { colorClass: "c4", colorHex: "#14b8a6", sparkline: "M0,32 L15,26 L30,22 L45,18 L60,16 L75,11 L90,8 L105,5 L120,1" },
        { colorClass: "c5", colorHex: "#a855f7", sparkline: "M0,28 L15,25 L30,20 L45,22 L60,14 L75,10 L90,8 L105,4 L120,1" },
        { colorClass: "c6", colorHex: "#f59e0b", sparkline: "M0,30 L15,26 L30,24 L45,19 L60,18 L75,13 L90,9 L105,5 L120,2" },
        { colorClass: "c7", colorHex: "#0ea5e9", sparkline: "M0,29 L15,25 L30,23 L45,17 L60,15 L75,11 L90,7 L105,4 L120,1" },
      ];

      const mappedDb = dbStartups.map((s, idx) => {
        const pal = PALETTE[idx % PALETTE.length];
        return {
          id: s.id || `st-db-${idx}`,
          num: String(idx + 1).padStart(2, "0"),
          name: s.companyName,
          badge: s.industry || "",
          stage: s.stage ? (s.stage.includes("Round") ? s.stage : `${s.stage} Round`) : "",
          tagline: s.tagline || s.description?.slice(0, 90) || "",
          metrics: s.totalRaised ? `Raised ${s.totalRaised}` : "",
          location: s.location || "",
          seeking: s.seeking || "",
          colorClass: pal.colorClass,
          colorHex: pal.colorHex,
          sparkline: pal.sparkline,
        };
      });

      const finalStartups = mappedDb;

      res.json({
        startups: finalStartups,
        totalCount: dbStartups.length,
      });
    } catch (error) { next(error); }
  });

  router.get("/advisors", async (req, res, next) => {
    try {
      let isAuthenticated = false;
      try {
        const token = extractBearerToken(req.headers.authorization);
        if (token) {
          const payload = verifyToken(token);
          const viewer = payload?.sub ? await store.findUserById(payload.sub) : null;
          if (viewer && payload.pv === passwordVersion(viewer)) isAuthenticated = true;
        }
      } catch {}

      let advisors = [];
      if (typeof store.searchAdvisors === "function") {
        try {
          advisors = await store.searchAdvisors({});
        } catch {}
        // The store can hold the same advisor profile twice; list each advisor once.
        const seenAdvisors = new Set();
        advisors = advisors.filter((a) => {
          const key = a.id || a.userId;
          if (!key) return true;
          if (seenAdvisors.has(key)) return false;
          seenAdvisors.add(key);
          return true;
        });
      }

      const hiddenAdvisors = await internalUserIds(store);
      advisors = advisors.filter((a) => !hiddenAdvisors.has(a.userId));

      // Check all approved platform users for newly created advisor accounts
      try {
        if (typeof store.listUsers === "function") {
          const allApproved = await store.listUsers({ status: "approved" });
          for (const u of allApproved) {
            if (u.approvedRoles?.includes("advisor") && !isInternalUser(u)) {
              const already = advisors.some((a) => (a.userId && a.userId === u.id) || a.id === u.id);
              if (!already) {
                let userProfile = null;
                try {
                  userProfile = await store.findAdvisorProfileByUserId(u.id);
                } catch {}
                // An advisor who chose to hide the profile stays hidden.
                if (userProfile?.isPublic === false) continue;
                advisors.unshift({
                  id: userProfile?.id || `user-adv-${u.id}`,
                  userId: u.id,
                  name: u.fullName,
                  title: userProfile?.title || "Financial Advisor",
                  location: u.location || "",
                  bio: userProfile?.bio || u.bio || "",
                  yearsExperience: userProfile?.yearsExperience ?? null,
                  clientsHelped: userProfile?.clientsHelped ?? 0,
                  specialization: userProfile?.specialization || "",
                  typicalRate: userProfile?.typicalRate || "",
                  availability: userProfile?.availability || "",
                  industries: userProfile?.industries || [],
                  expertiseAreas: userProfile?.expertiseAreas || [],
                  credibilityScore: userProfile?.credibilityScore ?? null,
                  credibilityTier: userProfile?.credibilityTier || null,
                  isVerified: userProfile?.isVerified === true,
                  avatarUrl: u.avatarUrl || userProfile?.avatarUrl || null,
                });
              }
            }
          }
        }
      } catch {}

      // Signed-out visitors only get counts. Member names are never listed publicly,
      // and nothing here is invented: counts come from real group memberships.
      const enrichedAdvisors = await Promise.all(
        advisors.map(async (adv) => {
          let membersCount = 0;
          try {
            if (typeof store.listGroupsByAdvisor === "function") {
              const groups = await store.listGroupsByAdvisor(adv.userId);
              membersCount = groups.reduce((acc, g) => acc + (g.memberCount || 0), 0);
            }
          } catch {}
          return { ...adv, isVerified: adv.isVerified === true, membersCount, members: [] };
        }),
      );

      res.json({
        advisors: enrichedAdvisors,
        isAuthenticated,
      });
    } catch (error) { next(error); }
  });

  router.get("/blogs", async (_req, res, next) => {
    try {
      res.json({
        success: true,
        blogs: [
          {
            id: "blog-1",
            slug: "death-of-hype-advisory-ai-truth-logs",
            title: "The Death of Hype Advisory: How Dated Track Records Restore Trust",
            cardTitle: "Building Your Venture Truth",
            category: "AI & Credibility",
            readTime: "6 min read",
            date: "November 20, 2026",
            author: "Dr. Marcus Vance, CFA",
            snippet: "Dated track records that help founders separate real expertise from hindsight marketing.",
          },
          {
            id: "blog-2",
            slug: "cap-table-physics-anti-dilution-governance",
            title: "Advisor Equity Basics: Designing Milestone-Based Vesting",
            cardTitle: "Advisor Equity Basics",
            category: "Founder Strategy",
            readTime: "8 min read",
            date: "November 16, 2026",
            author: "Elena Rostova",
            snippet: "Understand advisor equity, vesting and milestones, and how to keep your cap table clean.",
          },
          {
            id: "blog-3",
            slug: "zero-knowledge-dealroom-syndicates",
            title: "Private Introductions: How Controlled Sharing Protects Founders and Investors",
            cardTitle: "Private Introductions",
            category: "Capital & Privacy",
            readTime: "7 min read",
            date: "November 11, 2026",
            author: "Tariq Al-Mansoor",
            snippet: "Connect with reviewed founders and investors, and control what you share and who can contact you.",
          },
          {
            id: "blog-4",
            slug: "macro-horizons-sovereign-dry-powder-2027",
            title: "Fundraising in a Profit-Focused Market: What Founders Should Know",
            cardTitle: "Fundraising in a Profit-Focused Market",
            category: "Founder Finance",
            readTime: "5 min read",
            date: "November 04, 2026",
            author: "MoneyMinds Editorial Team",
            snippet: "Why investors are paying more attention to profitability and cash discipline, and what founders can do about it.",
          },
        ],
      });
    } catch (error) { next(error); }
  });

  return router;
}
