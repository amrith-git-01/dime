export type RootAppRoute =
  | "auth"
  | "bootstrapping"
  | "setup"
  | "main"
  | "retry";

/** What the app knows about the signed-in user's profile, from `/me` or the copy kept on disk. */
export type ProfileKnowledge = "has-username" | "no-username" | "unknown";

/** Where the `/me` request stands: no answer yet, answered, or failed (no response, timeout, 401, 5xx). */
export type MeRequestState = "pending" | "success" | "failed";

/**
 * What the sign-in that started this run said about the user (see `signInHintStore`):
 * `none` for a cold start with a stored session, `onboarded` / `not-onboarded` from the server's
 * flag, `unknown` for a fresh sign-in on a server that sends no flag.
 */
export type SignInKnowledge =
  | "none"
  | "onboarded"
  | "not-onboarded"
  | "unknown";

/**
 * Which root screen to show.
 *
 * A signed-in user is never sent back to sign-in or to profile setup because of a failed
 * request: setup needs a profile that is known to have no username (from a successful `/me`,
 * now or earlier). With nothing known and `/me` failing (offline, a timeout), the app opens on
 * the main tabs and works from its persisted data; a later successful `/me` corrects the route.
 *
 * A sign-in that just happened is different: a brand-new user must not land on Home without a
 * profile. The server's `onboarded` flag settles it; with no flag and a failed `/me` there is
 * nothing to go on, so the route is `retry` (a screen with a Retry button) instead of guessing.
 */
export function resolveRootAppRoute(input: {
  signedIn: boolean;
  profile: ProfileKnowledge;
  me: MeRequestState;
  signIn?: SignInKnowledge;
}): RootAppRoute {
  const { signedIn, profile, me, signIn = "none" } = input;
  if (!signedIn) {
    return "auth";
  }
  if (profile === "has-username") {
    return "main";
  }
  // The server just said this user has not finished setup: no need to wait for /me to confirm it.
  if (signIn === "not-onboarded") {
    return "setup";
  }
  if (me === "pending") {
    return "bootstrapping";
  }
  if (profile === "no-username") {
    return "setup";
  }
  // Nothing known about the profile and /me did not answer.
  if (signIn === "unknown") {
    return "retry";
  }
  return "main";
}
