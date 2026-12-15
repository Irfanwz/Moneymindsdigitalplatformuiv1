export function shouldSeedDemoProfiles(nodeEnv, enabled) {
  return nodeEnv !== "production" && enabled === "true";
}

// Demo accounts (known passwords) may only ever exist outside production.
export function shouldSeedDemoAccounts(nodeEnv, enabled, storeMode) {
  if (nodeEnv === "production") return false;
  return shouldSeedDemoProfiles(nodeEnv, enabled) || storeMode === "memory";
}

export function productionConfigurationErrors(config) {
  if (config.nodeEnv !== "production") return [];
  const errors = [];
  const hasSupabase = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
  const hasMongo = Boolean(config.mongoUri);
  if (!hasSupabase && !hasMongo) errors.push("Production requires persistent storage: configure MONGODB_URI (or SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).");
  if (!config.jwtSecret || config.jwtSecret.length < 32 || config.jwtSecret === "moneyminds-dev-secret") errors.push("JWT_SECRET must contain at least 32 characters in production.");
  if (config.adminTwoFactorRequired && !config.twoFactorEnabled) errors.push("TWO_FACTOR_ENABLED cannot be false while administrator 2FA is required.");
  // Setting both flags to false would otherwise slip past the check above and leave admins on password only.
  if (!config.twoFactorEnabled) errors.push("Production requires two-factor authentication: remove TWO_FACTOR_ENABLED=false.");
  if (!config.adminTwoFactorRequired) errors.push("Production requires administrator 2FA: remove ADMIN_2FA_REQUIRED=false.");
  if (!config.adminPassword || config.adminPassword.length < 12) errors.push("ADMIN_PASSWORD must contain at least 12 characters in production.");
  // The example file's placeholders are long enough to pass the length checks but are public.
  if (/CHANGE_ME|change-this/i.test(config.jwtSecret || "")) errors.push("JWT_SECRET is still the example placeholder. Generate a new random value.");
  if (/CHANGE_ME/i.test(config.adminPassword || "")) errors.push("ADMIN_PASSWORD is still the example placeholder. Choose a new password.");
  // Without a mail provider the sign-in code is never delivered, locking everyone out.
  if (config.emailOtpEnabled && !config.sendgridApiKey) errors.push("EMAIL_OTP_ENABLED requires SENDGRID_API_KEY, otherwise nobody can sign in. Set the key (and SENDGRID_FROM_EMAIL), or set EMAIL_OTP_ENABLED=false.");
  return errors;
}
