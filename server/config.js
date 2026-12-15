import { productionConfigurationErrors, productionConfigurationWarnings } from "./bootstrapPolicy.js";
import dotenv from "dotenv";

if (process.env.NODE_ENV !== "test") dotenv.config();

function toNumber(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  apiPort: toNumber(process.env.API_PORT, 3001),
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://127.0.0.1:5173",
  jwtSecret: process.env.JWT_SECRET ?? "moneyminds-dev-secret",
  adminEmail: process.env.ADMIN_EMAIL ?? "admin@moneyminds.local",
  adminPassword: process.env.ADMIN_PASSWORD ?? "Admin123!",
  adminName: process.env.ADMIN_NAME ?? "Platform Admin",
  // Only an explicit false disables the factor; unset/invalid values keep it on.
  twoFactorEnabled: process.env.TWO_FACTOR_ENABLED?.trim().toLowerCase() !== "false",
  // Administrators must have an authenticator app enrolled before the console works.
  // On by default everywhere except automated tests; set ADMIN_2FA_REQUIRED=false only for local development.
  adminTwoFactorRequired: process.env.ADMIN_2FA_REQUIRED?.trim().toLowerCase() === "true"
    || (process.env.ADMIN_2FA_REQUIRED?.trim().toLowerCase() !== "false" && process.env.NODE_ENV !== "test"),
  // Set EMAIL_OTP_ENABLED=false in .env to skip email OTP during local development.
  emailOtpEnabled: process.env.EMAIL_OTP_ENABLED?.trim().toLowerCase() !== "false",
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  mongoUri: process.env.MONGODB_URI ?? "",
  mongoDbName: process.env.MONGODB_DB ?? "moneyminds",
  sendgridApiKey: process.env.SENDGRID_API_KEY ?? "",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  nodeEnv: process.env.NODE_ENV ?? "development",
  // Only an explicit false disables HTTP request limits in development/test.
  rateLimitsEnabled: process.env.RATE_LIMITS_ENABLED?.trim().toLowerCase() !== "false",
  // AI Services
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  openaiApiKey: process.env.OPENAI_API_KEY ?? "",
  groqApiKey: process.env.GROQ_API_KEY ?? "",
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.8-flash",
  // Optional comma-separated pool; a non-empty list takes precedence over the single key.
  groqApiKeys: (process.env.GROQ_API_KEYS ?? "").split(",").map(key => key.trim()).filter(Boolean),
  tavilyApiKey: process.env.TAVILY_API_KEY ?? "",
  // Auto tries configured providers in order: Groq, Gemini, Anthropic.
  aiProvider: process.env.AI_PROVIDER ?? "auto",
  groqModel: process.env.GROQ_MODEL ?? "openai/gpt-oss-20b",
  anthropicModel: process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5-20251001",
  groqVisionModel: process.env.GROQ_VISION_MODEL ?? "qwen/qwen3.8-27b",
  // Market Data
  coingeckoApiKey: process.env.COINGECKO_API_KEY ?? "",
  alphaVantageKey: process.env.ALPHA_VANTAGE_KEY ?? "",
  finnhubApiKey: process.env.FINNHUB_API_KEY ?? "",
  // Billing
  // The platform sells in Canadian dollars with provincial tax unless PAYMENT_CURRENCY=USD is set explicitly.
  paymentCurrency: (process.env.PAYMENT_CURRENCY ?? "CAD").trim().toUpperCase() === "USD" ? "USD" : "CAD",
  subscriptionPeriodDays: toNumber(process.env.SUBSCRIPTION_PERIOD_DAYS, 30),
  renewalWindowDays: toNumber(process.env.SUBSCRIPTION_RENEWAL_WINDOW_DAYS, 7),
  platformFeePercent: Math.min(100, Math.max(0, Number(process.env.PLATFORM_FEE_PERCENT ?? 0) || 0)),
  payoutMinimum: Math.max(0, Number(process.env.PAYOUT_MINIMUM ?? 50) || 0),
  // Monitoring: POST a redacted JSON alert to this URL on every unhandled server error.
  errorAlertWebhookUrl: process.env.ERROR_ALERT_WEBHOOK_URL ?? "",
  verificationBucket: process.env.VERIFICATION_BUCKET ?? "verification-documents",
  termsVersion: process.env.TERMS_VERSION ?? "2026-12",
};

export const isSupabaseConfigured =
  config.supabaseUrl.length > 0 && config.supabaseServiceRoleKey.length > 0;
export const isMongoConfigured = config.mongoUri.length > 0;

export const isEmailConfigured = config.sendgridApiKey.length > 0;

export function shouldSkipRateLimit() {
  return ["development", "test"].includes(config.nodeEnv) && !config.rateLimitsEnabled;
}

export const isStripeConfigured =
  config.stripeSecretKey.length > 0 && config.stripeWebhookSecret.length > 0;

export function getGroqApiKeys(settings = config) {
  const keys = (settings.groqApiKeys ?? []).filter(key => typeof key === "string" && key.trim());
  return [...new Set((keys.length ? keys : [settings.groqApiKey]).map(key => (key || "").trim()).filter(Boolean))];
}

export const isAIConfigured = config.anthropicApiKey.length > 0 || getGroqApiKeys().length > 0 || config.geminiApiKey.length > 0;
export const isGroqConfigured = getGroqApiKeys().length > 0;
export const isTavilyConfigured = config.tavilyApiKey.length > 0;
export const isMarketDataConfigured = config.alphaVantageKey.length > 0 || config.finnhubApiKey.length > 0;

// In production, fail fast if critical env vars are missing
if (config.nodeEnv === "production") {
  const required = [
    ["JWT_SECRET", config.jwtSecret === "moneyminds-dev-secret" ? "" : config.jwtSecret],
    ["CLIENT_ORIGIN", process.env.CLIENT_ORIGIN],
    ["ADMIN_EMAIL", process.env.ADMIN_EMAIL],
    ["ADMIN_PASSWORD", process.env.ADMIN_PASSWORD],
  ];

  const missing = required.filter(([, value]) => !value).map(([key]) => key);

  if (missing.length > 0) {
    console.error(`[STARTUP ERROR] Missing required environment variables:\n  ${missing.join("\n  ")}`);
    process.exit(1);
  }

  const configurationErrors = productionConfigurationErrors(config);
  if (configurationErrors.length) {
    console.error(`[STARTUP ERROR] ${configurationErrors.join("\n")}`);
    process.exit(1);
  }

  for (const warning of productionConfigurationWarnings(config)) console.warn(`[STARTUP WARN] ${warning}`);

  if (!isEmailConfigured) {
    console.warn("[STARTUP WARN] SENDGRID_API_KEY not set — emails will not be sent.");
  }

  if (!isStripeConfigured) {
    console.warn("[STARTUP WARN] STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET not set — paid checkout is disabled.");
  }
}
