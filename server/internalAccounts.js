// Internal accounts (isInternal: true) can sign in and be used for testing, but the public never
// sees them: they are left out of the public directory, the public statistics, the accuracy figure
// and group browsing. Administrators still see and manage them.
export const isInternalUser = (user) => user?.isInternal === true;

// Ids of all internal users, for filtering records that only carry a user id.
export async function internalUserIds(store) {
  if (typeof store.listUsers !== "function") return new Set();
  const users = await store.listUsers({});
  return new Set(users.filter(isInternalUser).map((u) => u.id));
}

// A deleted (anonymised) account. Accounts deleted by older code have no deletedAt, only the
// anonymised @deleted.invalid address, so both are checked (NEW-05).
export const isDeletedAccount = (user) =>
  Boolean(user?.deletedAt) || /@deleted\.invalid$/i.test(user?.email || "");
