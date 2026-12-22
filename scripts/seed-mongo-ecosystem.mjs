import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { hashPassword } from "../server/auth.js";

dotenv.config();

const mongoUri = process.env.MONGODB_URI;
const mongoDbName = process.env.MONGODB_DB || "moneyminds";

if (!mongoUri) {
  console.error("Missing MONGODB_URI in environment.");
  process.exit(1);
}

// "moneyminds" is the database the live site uses. Writing there needs an explicit flag, and the
// live API must be stopped first: it keeps the data in memory and writes it back.
if (mongoDbName === "moneyminds" && !process.argv.includes("--live")) {
  console.error('Refusing to seed "moneyminds" (the live database) without --live. Stop the live API first.');
  process.exit(1);
}

// Collections to leave out, e.g. SEED_SKIP=payments,billing_ledger,payouts,admin_audit
const SKIP = new Set((process.env.SEED_SKIP || "").split(",").map((s) => s.trim()).filter(Boolean));

const SECTORS = [
  "FinTech",
  "AI & Machine Learning",
  "CleanTech & Energy",
  "HealthTech",
  "Enterprise SaaS",
  "Cybersecurity",
  "Digital Assets & Web3",
  "Biotech",
  "Supply Chain & Logistics",
  "InsurTech",
];

const STAGES = ["Pre-Seed", "Seed", "Series A", "Series B", "Growth"];
const CITIES = [
  "New York, NY",
  "San Francisco, CA",
  "London, UK",
  "Toronto, Canada",
  "Singapore",
  "Austin, TX",
  "Boston, MA",
  "Zurich, Switzerland",
  "Dubai, UAE",
  "Chicago, IL",
];

const INVESTOR_TYPES = [
  "Venture Capital",
  "Angel Syndicate",
  "Family Office",
  "Institutional Fund",
  "Corporate VC",
];

const FIRST_NAMES = [
  "Alex", "Maya", "Liam", "Sophia", "Ethan", "Nadia", "Lucas", "Aria", "Noah", "Zara",
  "Daniel", "Elena", "Marcus", "Priya", "Oliver", "Hannah", "Julian", "Claire", "Victor", "Amara",
  "Samuel", "Chloe", "Adrian", "Leila", "Caleb",
];

const LAST_NAMES = [
  "Mercer", "Patel", "Chen", "Vance", "Brooks", "Al-Mansoor", "Kowalski", "Sterling", "Okafor", "Lindqvist",
  "Reyes", "Goldman", "Nakamura", "Bennett", "Sinclair", "Sato", "Haddad", "Moreau", "Keller", "Rao",
];

const AGENT_KEYS = [
  "verification",
  "due-diligence",
  "profile-quality",
  "document",
  "signal-sentiment",
  "signal-prediction",
  "prediction-check",
  "credibility",
  "investor-1",
  "investor-2",
  "investor-3",
  "investor-4",
  "investor-5",
  "investor-6",
];

const pick = (arr, i) => arr[i % arr.length];
const fullName = (i, offset = 0) =>
  `${pick(FIRST_NAMES, i + offset)} ${pick(LAST_NAMES, Math.floor((i + offset) * 3) + 1)}`;

// Deterministic valid UUIDv4-format IDs so adminMutate UUID checks pass on seeded rows.
const seedUuid = (prefixHex, n) =>
  `${prefixHex.padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

const isoDaysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();

async function upsertBatch(col, items) {
  if (SKIP.has(col.collectionName)) return;
  if (!items.length) return;
  // Clean legacy non-UUID seed rows if present
  await col.deleteMany({ _docKey: { $regex: "^seed-" } });
  const bulk = items.map((item) => ({
    replaceOne: {
      filter: { _docKey: item._docKey },
      replacement: item,
      upsert: true,
    },
  }));
  await col.bulkWrite(bulk, { ordered: false });
}

async function upsertMapBatch(col, entries) {
  if (SKIP.has(col.collectionName)) return;
  if (!entries.length) return;
  await col.deleteMany({ key: { $regex: "^seed-" } });
  const bulk = entries.map(([key, value]) => ({
    replaceOne: {
      filter: { key },
      replacement: { key, value },
      upsert: true,
    },
  }));
  await col.bulkWrite(bulk, { ordered: false });
}

async function run() {
  const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await mongo.connect();
  const db = mongo.db(mongoDbName);
  const now = new Date().toISOString();
  const passwordHash = await hashPassword("MoneyMinds2026!");

  const users = [];
  const startups = [];
  const investors = [];
  const advisors = [];
  const groups = [];
  const groupMembers = [];
  const signals = [];
  const signalComments = [];
  const trainings = [];
  const enrollments = [];
  const connections = [];
  const notifications = [];
  const verifications = [];
  const profileVerifications = [];
  const credibilityHistory = [];
  const payments = [];
  const ledger = [];
  const payouts = [];
  const adminReviews = [];
  const adminAudit = [];
  const agentRunsEntries = [];
  const savedStartupsEntries = [];

  // 1. Seed 50 Startups
  for (let i = 1; i <= 50; i++) {
    const email = `startup.${i}@moneyminds-seed.local`;
    const userId = seedUuid("10000000", i);
    const name = fullName(i, 0);
    const sector = pick(SECTORS, i);
    const stage = pick(STAGES, i);
    const city = pick(CITIES, i);
    const companyName = `${pick(["Nova", "Vanguard", "Vertex", "Quantum", "Aegis", "Helios", "Pulse", "Stratos", "Cobalt", "Meridian"], i)} ${pick(["Labs", "Capital", "Systems", "Dynamics", "AI", "Pay", "Grid", "Bio", "Cloud", "Metrics"], Math.floor(i / 2))} ${i}`;
    const createdAt = isoDaysAgo(60 - i);

    users.push({
      _docKey: userId,
      id: userId,
      fullName: name,
      email,
      passwordHash,
      phone: `+1-415-555-${String(1000 + i).slice(-4)}`,
      location: city,
      bio: `Founder & CEO at ${companyName}, building institutional-grade ${sector} infrastructure.`,
      status: i <= 45 ? "approved" : "pending",
      requestedRoles: ["startup"],
      approvedRoles: i <= 45 ? ["startup"] : [],
      currentRole: "startup",
      isAdmin: false,
      isSuspended: false,
      createdAt,
      updatedAt: now,
    });

    const goal = 500000 + i * 250000;
    const raised = Math.round(goal * 0.45);
    const valuation = goal * 6;

    startups.push({
      _docKey: userId,
      id: seedUuid("11000000", i),
      userId,
      isVerified: i <= 45,
      verifiedAt: i <= 45 ? createdAt : null,
      companyName,
      companyLogo: "",
      tagline: `Next-generation ${sector} platform at ${stage} scale`,
      industry: sector,
      foundedYear: 2020 + (i % 5),
      location: city,
      description: `${companyName} delivers audited ${sector.toLowerCase()} workflows for institutional teams across ${city}.`,
      website: `https://example-${i}.moneyminds.local`,
      linkedin: "",
      twitter: "",
      contactEmail: email,
      stage,
      totalRaised: String(raised),
      fundingGoal: String(goal),
      valuation: String(valuation),
      pitch: `Scaling ${sector} adoption with recurring enterprise contracts.`,
      categories: [sector, stage],
      teamMembers: [
        { name, role: "Founder & CEO" },
        { name: fullName(i, 7), role: "CTO" },
      ],
      isPublic: true,
      showContactInfo: true,
      allowAdvisorInvitations: true,
      createdAt,
      updatedAt: now,
    });
  }

  // 2. Seed 50 Investors
  for (let i = 1; i <= 50; i++) {
    const email = `investor.${i}@moneyminds-seed.local`;
    const userId = seedUuid("20000000", i);
    const name = fullName(i, 11);
    const firmName = `${pick(["BlueHarbor", "Crestview", "Summit", "Oakridge", "Beacon", "Northstar", "Atlas", "Keystone", "Pinnacle", "Harborline"], i)} ${pick(["Ventures", "Partners", "Capital", "Fund", "Holdings"], Math.floor(i / 2))} ${i}`;
    const sectorA = pick(SECTORS, i);
    const sectorB = pick(SECTORS, i + 3);
    const stage = pick(STAGES, i);
    const city = pick(CITIES, i + 2);
    const createdAt = isoDaysAgo(58 - i);

    users.push({
      _docKey: userId,
      id: userId,
      fullName: name,
      email,
      passwordHash,
      phone: `+1-212-555-${String(2000 + i).slice(-4)}`,
      location: city,
      bio: `Principal investor at ${firmName} backing ${sectorA} and ${sectorB} founders.`,
      status: i <= 46 ? "approved" : "pending",
      requestedRoles: ["investor"],
      approvedRoles: i <= 46 ? ["investor"] : [],
      currentRole: "investor",
      isAdmin: false,
      isSuspended: false,
      createdAt,
      updatedAt: now,
    });

    const minTicket = 50000 + (i % 5) * 50000;
    const maxTicket = minTicket * 10;

    investors.push({
      _docKey: userId,
      id: seedUuid("21000000", i),
      userId,
      isVerified: i <= 46,
      verifiedAt: i <= 46 ? createdAt : null,
      investorType: pick(INVESTOR_TYPES, i),
      preferredStage: stage,
      minInvestment: String(minTicket),
      maxInvestment: String(maxTicket),
      portfolioSize: String(8 + (i % 25)),
      investmentThesis: `Backing high-conviction ${sectorA} and ${sectorB} teams at ${stage} with audited governance.`,
      industries: [sectorA, sectorB],
      otherInterests: "Secondary liquidity & co-investment syndicates",
      geographicFocus: city,
      firmName,
      title: "Managing Partner",
      website: `https://fund-${i}.moneyminds.local`,
      linkedin: "",
      twitter: "",
      contactEmail: email,
      bio: `Active institutional allocator across North America, Europe, and MENA.`,
      isPrivate: false,
      anonymousBrowsing: false,
      showInvestmentPreferences: true,
      allowConnectionRequests: true,
      showContactInfo: true,
      createdAt,
      updatedAt: now,
    });

    if (i <= 20) {
      savedStartupsEntries.push([
        userId,
        [seedUuid("10000000", i), seedUuid("10000000", ((i + 4) % 45) + 1)],
      ]);
    }
  }

  // 3. Seed 50 Advisors + Groups + Signals + Credibility History + Trainings
  for (let i = 1; i <= 50; i++) {
    const email = `advisor.${i}@moneyminds-seed.local`;
    const userId = seedUuid("30000000", i);
    const name = fullName(i, 19);
    const sectorA = pick(SECTORS, i);
    const sectorB = pick(SECTORS, i + 4);
    const city = pick(CITIES, i + 5);
    const score = 68 + ((i * 7) % 30);
    const tier =
      score >= 90 ? "elite" : score >= 80 ? "senior" : score >= 72 ? "established" : "developing";
    const createdAt = isoDaysAgo(55 - i);

    users.push({
      _docKey: userId,
      id: userId,
      fullName: name,
      email,
      passwordHash,
      phone: `+44-20-7946-${String(3000 + i).slice(-4)}`,
      location: city,
      bio: `Senior ${sectorA} strategist and audited market analyst with ${6 + (i % 18)} years of institutional experience.`,
      status: i <= 47 ? "approved" : "pending",
      requestedRoles: ["advisor"],
      approvedRoles: i <= 47 ? ["advisor"] : [],
      currentRole: "advisor",
      isAdmin: false,
      isSuspended: false,
      createdAt,
      updatedAt: now,
    });

    advisors.push({
      _docKey: userId,
      id: seedUuid("31000000", i),
      userId,
      isVerified: i <= 47,
      verifiedAt: i <= 47 ? createdAt : null,
      title: `${sectorA} Strategist & Audited Advisor`,
      bio: `Advising growth-stage founders and institutional desks across ${sectorA} and ${sectorB}.`,
      website: `https://advisor-${i}.moneyminds.local`,
      linkedin: "",
      twitter: "",
      contactEmail: email,
      yearsExperience: 6 + (i % 18),
      clientsHelped: 12 + i * 2,
      specialization: sectorA,
      previousRoles: `Former VP Strategy, ${sectorA} Desk`,
      expertiseAreas: [
        { area: sectorA, level: "Expert" },
        { area: sectorB, level: "Senior" },
      ],
      certifications: [{ name: "CFA Charterholder" }],
      industries: [sectorA, sectorB],
      preferredStage: pick(STAGES, i),
      engagementType: "Advisory Retainer",
      availability: "Available",
      typicalRate: String(250 + (i % 6) * 75),
      servicesOffered: "Capital Strategy, Due Diligence, Market Signals",
      isPublic: true,
      showContactInfo: true,
      allowConnectionRequests: true,
      showTestimonials: true,
      credibilityScore: score,
      credibilityTier: tier,
      credibilityUpdatedAt: now,
      createdAt,
      updatedAt: now,
    });

    if (i <= 15) {
      const chId = seedUuid("32000000", i);
      credibilityHistory.push({
        _docKey: chId,
        id: chId,
        advisorId: userId,
        score,
        tier,
        totalPredictions: 12 + i,
        breakdown: { correct: 9 + (i % 6), partial: 2, incorrect: 1, pending: 2 },
        recordedAt: isoDaysAgo(i),
      });

      const groupId = seedUuid("40000000", i);
      groups.push({
        _docKey: groupId,
        id: groupId,
        advisorId: userId,
        name: `${sectorA} Institutional Desk #${i}`,
        description: `Verified market signals, deal-flow briefings, and macro commentary on ${sectorA}.`,
        isPaid: i % 2 === 0,
        monthlyFee: i % 2 === 0 ? "199" : "0",
        memberCount: 5 + i * 2,
        signalCount: 2,
        createdAt,
        updatedAt: now,
      });

      for (let m = 1; m <= 2; m++) {
        const memberUserId = seedUuid("20000000", ((i + m) % 45) + 1);
        const gmKey = `${memberUserId}:${groupId}`;
        groupMembers.push({
          _docKey: gmKey,
          id: seedUuid("41000000", i * 10 + m),
          groupId,
          userId: memberUserId,
          status: "active",
          joinedAt: isoDaysAgo(10 - m),
        });
      }

      const sigId = seedUuid("50000000", i);
      const tickers = ["BTC", "ETH", "NVDA", "MSFT", "COIN", "TSLA", "SPY", "AAPL"];
      signals.push({
        _docKey: sigId,
        id: sigId,
        groupId,
        advisorId: userId,
        title: `${sectorA} Institutional Allocation Signal #${i}`,
        content: `Audited thesis update for ${sectorA} operators and venture allocators.`,
        postType: "signal",
        signalType: i % 3 === 0 ? "Bearish" : "Bullish",
        sentiment: i % 3 === 0 ? "bearish" : "bullish",
        sentimentConfidence: 84 + (i % 14),
        predictionTicker: pick(tickers, i),
        predictionDirection: i % 3 === 0 ? "down" : "up",
        predictionResult: i <= 10 ? "correct" : "pending",
        predictionAccuracy: i <= 10 ? 86 + (i % 12) : null,
        createdAt: isoDaysAgo(14 - (i % 10)),
        updatedAt: now,
      });

      const commentId = seedUuid("51000000", i);
      signalComments.push({
        _docKey: commentId,
        id: commentId,
        signalId: sigId,
        userId: seedUuid("20000000", i),
        authorName: fullName(i, 11),
        content: "Strong breakdown of institutional flows and downside risk.",
        createdAt: isoDaysAgo(5),
      });
    }

    if (i <= 12) {
      const trainingId = seedUuid("60000000", i);
      trainings.push({
        _docKey: trainingId,
        id: trainingId,
        advisorId: userId,
        title: `${sectorA} Institutional Diligence Masterclass`,
        description: `Hands-on cohort covering valuation, unit economics, and regulatory diligence in ${sectorA}.`,
        type: i % 2 === 0 ? "paid" : "free",
        price: i % 2 === 0 ? 299 + i * 25 : 0,
        format: i % 2 === 0 ? "live_cohort" : "self_paced",
        duration: "4 weeks",
        schedule: "Thursdays 17:00 UTC",
        capacity: 40,
        enrolled: 12 + i,
        status: i <= 8 ? "ongoing" : "upcoming",
        topics: [sectorA, "Valuation", "Governance"],
        location: "Virtual Live",
        level: "Intermediate",
        createdAt,
        updatedAt: now,
      });

      const enrollId = seedUuid("61000000", i);
      enrollments.push({
        _docKey: enrollId,
        id: enrollId,
        trainingId,
        userId: seedUuid("10000000", i),
        status: "active",
        progress: 45 + (i % 50),
        enrolledAt: isoDaysAgo(7),
      });
    }
  }

  // 4. Connections & Notifications
  for (let i = 1; i <= 20; i++) {
    const connId = seedUuid("70000000", i);
    connections.push({
      _docKey: connId,
      id: connId,
      fromUserId: seedUuid("20000000", i),
      toUserId: seedUuid("10000000", i),
      status: i <= 14 ? "accepted" : "pending",
      message: "Interested in reviewing your Series A data room and audited metrics.",
      createdAt: isoDaysAgo(i),
      updatedAt: now,
    });

    const notifId = seedUuid("71000000", i);
    notifications.push({
      _docKey: notifId,
      id: notifId,
      userId: seedUuid("30000000", i),
      title: "Credibility Score Updated",
      message: "Your audited market signal performance has been updated.",
      type: "success",
      read: i % 2 === 0,
      createdAt: isoDaysAgo(i % 7),
    });
  }

  // 5. AI Verifications, Profile Verifications, & 28 AI Agent Runs
  for (let i = 1; i <= 30; i++) {
    const targetUserId =
      i <= 10
        ? seedUuid("10000000", i)
        : i <= 20
          ? seedUuid("20000000", i - 10)
          : seedUuid("30000000", i - 20);

    const verId = seedUuid("80000000", i);
    verifications.push({
      _docKey: verId,
      id: verId,
      userId: targetUserId,
      status: "complete",
      recommendation: i % 7 === 0 ? "review" : "approve",
      confidence: 82 + (i % 16),
      confidenceScore: 82 + (i % 16),
      credibilityScore: 80 + (i % 18),
      summary: "Corporate registration, domain identity, and public history verified.",
      findings: ["Entity active and in good standing", "No sanctions or fraud flags found"],
      redFlags: i % 7 === 0 ? ["Recent executive address update requires manual check"] : [],
      createdAt: isoDaysAgo(20 - (i % 15)),
      completedAt: isoDaysAgo(20 - (i % 15)),
    });

    if (i <= 20) {
      const pvId = seedUuid("81000000", i);
      profileVerifications.push({
        _docKey: pvId,
        id: pvId,
        userId: targetUserId,
        docType: i % 2 === 0 ? "business_registration" : "regulatory_license",
        docUrl: "",
        claimToVerify: "Institutional entity & identity verification",
        status: i <= 15 ? "approved" : "pending",
        aiConfidence: 91,
        aiReasoning: "Document metadata and issuer registry match account details.",
        createdAt: isoDaysAgo(10),
        updatedAt: now,
      });

      const revId = seedUuid("82000000", i);
      adminReviews.push({
        _docKey: revId,
        id: revId,
        userId: targetUserId,
        state: i <= 15 ? "resolved" : "open",
        notes: "Reviewed background check and supporting entity records.",
        updatedAt: now,
      });
    }
  }

  for (let i = 1; i <= 28; i++) {
    const agentKey = pick(AGENT_KEYS, i - 1);
    const runId = seedUuid("90000000", i);
    const targetUserId = seedUuid("10000000", ((i - 1) % 20) + 1);
    const isFailed = i === 14 || i === 27;
    const isRunning = i === 28;
    const promptTokens = 1200 + i * 140;
    const completionTokens = 650 + i * 85;
    const costUsd = Number((promptTokens * 0.000001 + completionTokens * 0.000002).toFixed(5));

    agentRunsEntries.push([
      runId,
      {
        id: runId,
        userId: targetUserId,
        agentKey,
        targetId: targetUserId,
        status: isFailed ? "failed" : isRunning ? "running" : "completed",
        stage: isFailed ? "tavily_search" : isRunning ? "synthesizing_report" : "complete",
        progress: isFailed ? 60 : isRunning ? 75 : 100,
        result: isFailed
          ? null
          : {
              summary: `Completed ${agentKey} intelligence analysis for ${pick(SECTORS, i)}.`,
              recommendation: "approve",
              confidence: 88,
              provider: i % 2 === 0 ? "groq" : "gemini",
              findings: [
                `Entity & sector telemetry validated for ${pick(SECTORS, i)}.`,
                "Governance and public filings show no compliance discrepancies.",
              ],
            },
        error: isFailed ? "Upstream rate limit during external source fetch." : null,
        events: [
          { at: isoDaysAgo(1), stage: "Queued" },
          { at: now, stage: isFailed ? "Failed" : "Completed" },
        ],
        usage: {
          provider: i % 2 === 0 ? "groq" : "gemini",
          model: i % 2 === 0 ? "openai/gpt-oss-20b" : "gemini-3.8-flash",
          inputTokens: promptTokens,
          outputTokens: completionTokens,
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
          costUsd,
          calls: isFailed
            ? []
            : [
                {
                  provider: i % 2 === 0 ? "groq" : "gemini",
                  model: i % 2 === 0 ? "openai/gpt-oss-20b" : "gemini-3.8-flash",
                  status: "response_received",
                  inputTokens: promptTokens,
                  outputTokens: completionTokens,
                  promptTokens,
                  completionTokens,
                  totalTokens: promptTokens + completionTokens,
                  costUsd,
                  startedAt: isoDaysAgo(15 - (i % 14)),
                },
              ],
        },
        createdAt: isoDaysAgo(15 - (i % 14)),
        startedAt: isoDaysAgo(15 - (i % 14)),
        completedAt: isRunning ? null : isoDaysAgo(15 - (i % 14)),
        updatedAt: now,
      },
    ]);
  }

  // 6. Payments, Billing Ledger, Payouts, Admin Audit
  for (let i = 1; i <= 15; i++) {
    const payId = seedUuid("a0000000", i);
    const advId = seedUuid("30000000", i);
    const invId = seedUuid("20000000", i);
    const amount = i % 2 === 0 ? 199 : 299;

    payments.push({
      _docKey: payId,
      id: payId,
      userId: invId,
      advisorId: advId,
      itemType: i % 2 === 0 ? "group" : "training",
      itemId: i % 2 === 0 ? seedUuid("40000000", i) : seedUuid("60000000", i),
      amount,
      currency: "usd",
      status: "completed",
      transactionRef: `cs_live_${String(i).padStart(4, "0")}`,
      createdAt: isoDaysAgo(i),
      updatedAt: now,
    });

    const ledId = seedUuid("a1000000", i);
    const fee = Number((amount * 0.1).toFixed(2));
    const net = Number((amount - fee).toFixed(2));
    ledger.push({
      _docKey: ledId,
      id: ledId,
      advisorId: advId,
      paymentId: payId,
      type: "earning",
      grossAmount: amount,
      platformFee: fee,
      netAmount: net,
      status: i <= 10 ? "available" : "pending",
      createdAt: isoDaysAgo(i),
    });

    if (i <= 5) {
      const poId = seedUuid("a2000000", i);
      payouts.push({
        _docKey: poId,
        id: poId,
        advisorId: advId,
        amount: net,
        status: i <= 3 ? "paid" : "requested",
        requestedAt: isoDaysAgo(i),
        paidAt: i <= 3 ? isoDaysAgo(i - 1) : null,
      });
    }

    const audId = seedUuid("b0000000", i);
    adminAudit.push({
      _docKey: audId,
      id: audId,
      actorId: seedUuid("00000000", 1),
      actorName: "Money Minds Admin",
      action: "user.approval",
      targetId: seedUuid("10000000", i),
      details: {
        status: "approved",
        approvedRoles: ["startup"],
        note: "Verified entity registration and founder identity.",
      },
      createdAt: isoDaysAgo(i),
    });
  }

  await upsertBatch(db.collection("users"), users);
  await upsertBatch(db.collection("startup_profiles"), startups);
  await upsertBatch(db.collection("investor_profiles"), investors);
  await upsertBatch(db.collection("advisor_profiles"), advisors);
  await upsertBatch(db.collection("advisor_groups"), groups);
  await upsertBatch(db.collection("advisor_group_members"), groupMembers);
  await upsertBatch(db.collection("advisor_signals"), signals);
  await upsertBatch(db.collection("signal_comments"), signalComments);
  await upsertBatch(db.collection("trainings"), trainings);
  await upsertBatch(db.collection("training_enrollments"), enrollments);
  await upsertBatch(db.collection("connections"), connections);
  await upsertBatch(db.collection("notifications"), notifications);
  await upsertBatch(db.collection("verifications"), verifications);
  await upsertBatch(db.collection("profile_verifications"), profileVerifications);
  await upsertBatch(db.collection("credibility_history"), credibilityHistory);
  await upsertBatch(db.collection("payments"), payments);
  await upsertBatch(db.collection("billing_ledger"), ledger);
  await upsertBatch(db.collection("payouts"), payouts);
  await upsertBatch(db.collection("admin_reviews"), adminReviews);
  await upsertBatch(db.collection("admin_audit"), adminAudit);
  await upsertMapBatch(db.collection("agent_runs"), agentRunsEntries);
  await upsertMapBatch(db.collection("saved_startups"), savedStartupsEntries);

  await mongo.close();
  console.log(
    `Seeded MongoDB (${mongoDbName}): 50 startups, 50 investors, 50 advisors, ${groups.length} groups, ${signals.length} signals, ${trainings.length} trainings, ${agentRunsEntries.length} agent runs, ${verifications.length} verifications, ${payments.length} payments, ${adminAudit.length} audit events.`,
  );
}

run().catch((err) => {
  console.error("Seed failed:", err.message || err);
  process.exit(1);
});
