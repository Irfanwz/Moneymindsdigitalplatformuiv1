// Demo accounts (isDemo: true) can sign in and be used for demonstrations and testing, but the
// public never sees them: they are left out of the public directory, the public statistics, the
// accuracy figure and group browsing. Administrators still see and manage them.
export const isDemoUser = (user) => user?.isDemo === true;

// Ids of all demo users, for filtering records that only carry a user id.
export async function demoUserIds(store) {
  if (typeof store.listUsers !== "function") return new Set();
  const users = await store.listUsers({});
  return new Set(users.filter(isDemoUser).map((u) => u.id));
}
