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
  if (!config.adminPassword || config.adminPassword.length < 12) errors.push("ADMIN_PASSWORD must contain at least 12 characters in production.");
  // The example file's placeholders are long enough to pass the length checks but are public.
  if (/CHANGE_ME|change-this/i.test(config.jwtSecret || "")) errors.push("JWT_SECRET is still the example placeholder. Generate a new random value.");
  if (/CHANGE_ME/i.test(config.adminPassword || "")) errors.push("ADMIN_PASSWORD is still the example placeholder. Choose a new password.");
  // Without a mail provider the sign-in code is never delivered, locking everyone out.
  if (config.emailOtpEnabled && !config.sendgridApiKey) errors.push("EMAIL_OTP_ENABLED requires SENDGRID_API_KEY, otherwise nobody can sign in. Set the key (and SENDGRID_FROM_EMAIL), or set EMAIL_OTP_ENABLED=false.");
  return errors;
}

// Not fatal: the operator may turn 2FA off on purpose, but it should be visible in the startup log.
export function productionConfigurationWarnings(config) {
  if (config.nodeEnv !== "production") return [];
  const warnings = [];
  if (!config.twoFactorEnabled) warnings.push("Two-factor authentication is turned off (TWO_FACTOR_ENABLED=false). Accounts sign in with a password only.");
  if (!config.adminTwoFactorRequired) warnings.push("Administrator 2FA is not required (ADMIN_2FA_REQUIRED=false). Admins sign in with a password only.");
  return warnings;
}
