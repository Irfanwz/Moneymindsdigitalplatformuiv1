export interface BlogArticle {
  id: string;
  slug: string;
  title: string;
  cardTitle: string;
  tagline: string;
  badge: string;
  category: string;
  readTime: string;
  date: string;
  author: {
    name: string;
    role: string;
    initials: string;
    avatarBg: string;
  };
  colorHex: string;
  accentGradient: string;
  cardGraphicType: "cubes" | "matrix" | "vault" | "horizons";
  graphicTitle: string;
  graphicSubtitle: string;
  snippet: string;
  executiveSummary: string;
  metrics: {
    label: string;
    value: string;
    trend: string;
  }[];
  contentSections: {
    heading: string;
    paragraphs: string[];
    callout?: {
      quote: string;
      source: string;
    };
    table?: {
      title: string;
      headers: string[];
      rows: string[][];
    };
  }[];
  tags: string[];
}

export const BLOG_ARTICLES: BlogArticle[] = [
  {
    id: "blog-1",
    slug: "death-of-hype-advisory-ai-truth-logs",
    title: "The Death of Hype Advisory: How Dated Track Records Restore Trust",
    cardTitle: "Building Your Venture Truth",
    tagline: "Building Your Venture Truth",
    badge: "AI & Credibility Architecture",
    category: "AI & Credibility",
    readTime: "6 min read",
    date: "November 20, 2026",
    author: {
      name: "Dr. Marcus Vance, CFA",
      role: "Senior Macro & Fintech Strategist",
      initials: "MV",
      avatarBg: "from-blue-600 to-indigo-700",
    },
    colorHex: "#3b82f6",
    accentGradient: "from-blue-600 via-indigo-600 to-cyan-500",
    cardGraphicType: "cubes",
    graphicTitle: "Building Your Venture Truth",
    graphicSubtitle: "Dated Signal Records",
    snippet: "Dated track records that help founders separate real expertise from hindsight marketing.",
    executiveSummary: "Founders and syndicates have long relied on self-reported advisor credentials and selective retrospectives. MoneyMinds takes a different approach: advisor profiles are reviewed by our team, and each signal is saved with the date it was made so it can be compared with what actually happened.",
    metrics: [
      { label: "Account Review", value: "Human", trend: "Every account is approved by our team" },
      { label: "Signals", value: "Dated", trend: "Saved with the time they were made" },
      { label: "Result Checks", value: "Automated", trend: "Compared with real market prices" },
    ],
    contentSections: [
      {
        heading: "1. The Problem with Unchecked Advice",
        paragraphs: [
          "Advisors often publish their wins and quietly drop their misses. Founders and investors then have to take a track record on trust, with no easy way to see what was really predicted and when.",
          "That makes it hard to tell real expertise from good marketing, and the cost lands on the people who acted on the advice.",
        ],
        callout: {
          quote: "A track record only means something if you can see what was said before the result was known.",
          source: "MoneyMinds Editorial Team",
        },
      },
      {
        heading: "2. How MoneyMinds Approaches It",
        paragraphs: [
          "Applicants are reviewed before they can join. We use AI tools and public web sources to help gather background information, and a person at MoneyMinds makes the final approval decision.",
          "Signals that advisors publish are saved with their creation date. Automated checks then compare them with later market prices, so members can see how past calls turned out.",
        ],
        table: {
          title: "Self-Reported Track Records vs. MoneyMinds",
          headers: ["Attribute", "Typical Self-Reported Model", "MoneyMinds"],
          rows: [
            ["Prediction History", "Chosen by the advisor", "Saved with the date it was made"],
            ["Result Checking", "None or self-reported", "Automated comparison with market prices"],
            ["Joining the Platform", "Anyone can claim credentials", "Reviewed and approved by our team"],
            ["Final Decision", "Not applicable", "Made by a person, not by AI alone"],
          ],
        },
      },
      {
        heading: "3. What This Means for Founders",
        paragraphs: [
          "A clearer record helps you decide who to trust with your time and your equity. It does not replace your own judgement: always do your own research, and speak to a qualified professional before making a financial decision.",
        ],
      },
    ],
    tags: ["Venture Capital", "AI Review", "Track Records", "Governance", "Fintech"],
  },
  {
    id: "blog-2",
    slug: "cap-table-physics-anti-dilution-governance",
    title: "Advisor Equity Basics: Designing Milestone-Based Vesting",
    cardTitle: "Advisor Equity Basics",
    tagline: "Advisor Equity & Milestones",
    badge: "Founder Strategy & Governance",
    category: "Founder Strategy",
    readTime: "8 min read",
    date: "November 16, 2026",
    author: {
      name: "Elena Rostova",
      role: "Venture Partner & Fractional CFO",
      initials: "ER",
      avatarBg: "from-emerald-600 to-teal-700",
    },
    colorHex: "#10b981",
    accentGradient: "from-emerald-600 via-teal-600 to-cyan-500",
    cardGraphicType: "matrix",
    graphicTitle: "Advisor Equity Basics",
    graphicSubtitle: "Milestone-Based Vesting",
    snippet: "Understand advisor equity, vesting and milestones, and how to keep your cap table clean.",
    executiveSummary: "Advisor equity is easy to give away and hard to take back. This guide explains how vesting schedules and milestones work, and how founders can structure advisor equity so that it rewards real contribution. It is general education, not legal or tax advice.",
    metrics: [
      { label: "Vesting", value: "Milestones", trend: "Tie equity to results, not only time" },
      { label: "Review", value: "Lawyer", trend: "Have any agreement checked by counsel" },
      { label: "Goal", value: "Clean cap table", trend: "Easier conversations with future investors" },
    ],
    contentSections: [
      {
        heading: "1. The 1% Trap: Why Calendar Vesting Fails Founders",
        paragraphs: [
          "The standard FAST agreement provides a convenient two-year monthly vesting schedule for startup advisors. In practice, some advisors contribute most of their value early on, which can leave founders with shareholders who are no longer active in later rounds.",
          "When institutional investors perform pre-Series A cap table diligence, dormant advisory equity stands out as dead weight that drains the employee option pool (ESOP) and requires costly recapitalizations.",
        ],
        callout: {
          quote: "A cap table should reflect active forward momentum, not sentimental favors signed over coffee.",
          source: "Elena Rostova, Venture Partner at MoneyMinds",
        },
      },
      {
        heading: "2. The Tri-Pillar Milestone Matrix",
        paragraphs: [
          "One common approach, shown here as an example only, splits advisor equity into tranches that each vest when a specific goal is reached.",
          "For example, one tranche might vest after an agreed onboarding period, another after a signed customer contract or investor term sheet, and another when agreed cost targets are met. The right structure depends on your company and should be agreed with your lawyer.",
        ],
        table: {
          title: "Example Advisor Equity Structure (illustrative only)",
          headers: ["Tranche", "Weight", "Vesting Trigger", "Verification Method"],
          rows: [
            ["Tranche A: Planning", "Example share", "Completion of an agreed financial plan", "Document reviewed by the founder"],
            ["Tranche B: Commercial Results", "Example share", "Introductions that lead to signed customers", "Signed contracts or invoices"],
            ["Tranche C: Fundraising", "Example share", "Investor term sheet issued", "Signed legal document"],
          ],
        },
      },
      {
        heading: "3. Preserving Optionality for Series A Syndicates",
        paragraphs: [
          "Milestone-based agreements can let a company take back equity that was not earned, if the agreement says so. Investors usually prefer a cap table where shareholders are still contributing. Ask a qualified lawyer to draft any advisor agreement.",
        ],
      },
    ],
    tags: ["Cap Table", "Equity", "Series A", "Advisor Agreements", "Founder Strategy"],
  },
  {
    id: "blog-3",
    slug: "zero-knowledge-dealroom-syndicates",
    title: "Private Introductions: How Controlled Sharing Protects Founders and Investors",
    cardTitle: "Private Introductions",
    tagline: "Private Introductions",
    badge: "Institutional Capital & Privacy",
    category: "Capital & Privacy",
    readTime: "7 min read",
    date: "November 11, 2026",
    author: {
      name: "Tariq Al-Mansoor",
      role: "Algorithmic Market & Syndicate Lead",
      initials: "TA",
      avatarBg: "from-purple-600 to-indigo-800",
    },
    colorHex: "#8b5cf6",
    accentGradient: "from-purple-600 via-violet-600 to-indigo-500",
    cardGraphicType: "vault",
    graphicTitle: "Private Introductions",
    graphicSubtitle: "Controlled Sharing",
    snippet: "Connect with reviewed founders and investors, and control what you share and who can contact you.",
    executiveSummary: "Sharing financial details with many funds at once creates risk for founders. MoneyMinds lets investors control what other members can see and requires their approval before anyone can contact them, so early conversations can stay private.",
    metrics: [
      { label: "Profile Visibility", value: "Your choice", trend: "Investors decide what others see" },
      { label: "Contact Requests", value: "Approved", trend: "Nobody can message you without approval" },
      { label: "Account Review", value: "Human", trend: "Every member is approved by our team" },
    ],
    contentSections: [
      {
        heading: "1. The Dilemma of Early Diligence",
        paragraphs: [
          "Founders raising seed and growth rounds often send pitch decks, financial models and customer lists to many funds. Once that information is shared, the founder has little control over where it goes next.",
          "Investors have the opposite concern: they do not want their interests and plans visible to everyone, or their inbox filled with unwanted pitches.",
        ],
        callout: {
          quote: "Early conversations go better when both sides control what they share.",
          source: "MoneyMinds Editorial Team",
        },
      },
      {
        heading: "2. Privacy Controls on MoneyMinds",
        paragraphs: [
          "Every member is reviewed before joining. Investors choose which parts of their profile other members can see, and connection requests must be approved before messages can be exchanged.",
          "Share sensitive documents only with people you have chosen to connect with, and use a signed agreement where you need legal protection. MoneyMinds is a platform for introductions and does not replace legal advice.",
        ],
        table: {
          title: "Open Sharing vs. Controlled Sharing",
          headers: ["Step", "Sending Files to Many Funds", "MoneyMinds"],
          rows: [
            ["Finding the Right People", "Cold emails to many funds", "Browse reviewed, approved members"],
            ["Investor Details", "Often public", "Visible only as the investor allows"],
            ["First Contact", "Anyone can email anyone", "Needs the other person's approval"],
            ["Member Quality", "Unknown", "Reviewed by our team before joining"],
          ],
        },
      },
      {
        heading: "3. Fewer, Better Conversations",
        paragraphs: [
          "Because members are reviewed and contact needs approval, conversations tend to start between people who actually want to talk. This saves time on both sides, though every deal still needs its own careful diligence.",
        ],
      },
    ],
    tags: ["Private Capital", "Privacy", "Syndicates", "Due Diligence"],
  },
  {
    id: "blog-4",
    slug: "macro-horizons-sovereign-dry-powder-2027",
    title: "Fundraising in a Profit-Focused Market: What Founders Should Know",
    cardTitle: "Fundraising in a Profit-Focused Market",
    tagline: "Cash Discipline & Fundraising",
    badge: "Fundraising & Finance",
    category: "Founder Finance",
    readTime: "5 min read",
    date: "November 04, 2026",
    author: {
      name: "MoneyMinds Editorial Team",
      role: "Editorial",
      initials: "MM",
      avatarBg: "from-amber-500 to-orange-700",
    },
    colorHex: "#f59e0b",
    accentGradient: "from-amber-500 via-orange-600 to-rose-500",
    cardGraphicType: "horizons",
    graphicTitle: "Profit-Focused Fundraising",
    graphicSubtitle: "Cash Discipline",
    snippet: "Why investors are paying more attention to profitability and cash discipline, and what founders can do about it.",
    executiveSummary: "Investors have become more focused on profitability and cash discipline than on growth at any cost. This article explains what that means for founders preparing to raise money. It is general commentary, not investment advice, and it does not use market data.",
    metrics: [
      { label: "Investor Focus", value: "Profitability", trend: "Cash discipline matters more" },
      { label: "Founder Task", value: "Know your burn", trend: "Track spending against revenue" },
      { label: "Planning", value: "Runway", trend: "Raise before cash gets tight" },
    ],
    contentSections: [
      {
        heading: "1. The End of Subsidized Growth",
        paragraphs: [
          "Between 2020 and 2022, tech valuations were driven primarily by top-line revenue growth with scant regard for unit economics or customer acquisition payback periods. Today, institutional syndicates demand positive contribution margins from day one.",
          "Founders who raised when valuations were high may find it harder to raise again on the same terms. Careful financial planning and cash management matter more in this environment.",
        ],
        callout: {
          quote: "Growth is vanity, margin is sanity, but verifiable cash conversion is sovereign reality.",
          source: "MoneyMinds Editorial Team",
        },
      },
      {
        heading: "2. Investors Prefer Proven Businesses",
        paragraphs: [
          "Many investors now say they prefer companies with real revenue and clear unit economics over those that rely only on growth stories.",
          "Whatever your investors prefer, clean and accurate financial statements make diligence faster. MoneyMinds reviews member applications, but it does not audit company financials.",
        ],
        table: {
          title: "What Investors Tend to Look For (illustrative, not market data)",
          headers: ["Business Profile", "Spending vs. Revenue", "Typical Investor View"],
          rows: [
            ["Profitable or close to it", "Low", "Usually attractive"],
            ["Growing with controlled spending", "Moderate", "Often positive"],
            ["Spending far ahead of revenue", "High", "Harder to raise; needs a clear plan"],
          ],
        },
      },
      {
        heading: "3. Strategic Recommendations for 2027",
        paragraphs: [
          "Before your next raise, review how much you spend compared with what you earn, check that advisor equity is still earning its place, and have your financial statements reviewed by a qualified accountant.",
        ],
      },
    ],
    tags: ["Valuation", "Fundraising", "B2B SaaS", "Cash Management"],
  },
];
