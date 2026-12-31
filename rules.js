// The AIs that may connect, and the exact address each one sends people back to.
//
// Any program can introduce itself as "Claude", because an AI types its own name when it registers. The address is
// what counts: the key to your workouts is delivered there. It's like checking the address on a parcel and not just
// the name. So this page shows our own name for the address, and refuses every other one.
const known = new Map([
  ["https://claude.ai/api/mcp/auth_callback", "Claude"],
  ["https://claude.com/api/mcp/auth_callback", "Claude"],
  ["https://agent.meta.ai/api/hatch/oauth/callback", "Muse"],
]);

/** Who really gets the key, or null if we don't know them. */
export function whoIsAt(address) {
  return known.get(address) ?? null;
}

/** Whether this is one of the known addresses, with Supabase's answer behind the question mark. */
export function isSafeToFollow(link) {
  try {
    const url = new URL(link);
    return known.has(url.origin + url.pathname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Supabase's reasons, in words a person can use. */
export function explain(status, reason) {
  if (reason === "signup_disabled" || reason === "user_not_found") {
    return "There is no Paired Workout account for this Apple Account. Use the one you use in the app.";
  }
  if (status === 404 || String(reason).startsWith("oauth_authorization")) {
    return "This request has expired. Go back to your AI and connect again.";
  }
  if (status === 429) return "Too many tries. Wait a few minutes and try again.";
  return "Something went wrong. Go back to your AI and connect again.";
}
