import {
  resolveRootAppRoute,
  type MeRequestState,
  type ProfileKnowledge,
  type SignInKnowledge,
} from "../resolveRootAppRoute";

function route(
  overrides: Partial<{
    signedIn: boolean;
    profile: ProfileKnowledge;
    me: MeRequestState;
    signIn: SignInKnowledge;
  }>,
) {
  return resolveRootAppRoute({
    signedIn: true,
    profile: "unknown",
    me: "pending",
    ...overrides,
  });
}

describe("resolveRootAppRoute", () => {
  describe("signed out", () => {
    it("goes straight to sign-in (the welcome screen)", () => {
      expect(route({ signedIn: false })).toBe("auth");
    });

    it("ignores anything the profile query says", () => {
      expect(route({ signedIn: false, profile: "has-username", me: "success" })).toBe("auth");
    });
  });

  describe("with a cached profile that has a username", () => {
    it.each<MeRequestState>(["pending", "success", "failed"])(
      "opens the main tabs straight away (/me %s)",
      (me) => {
        expect(route({ profile: "has-username", me })).toBe("main");
      },
    );
  });

  describe("/me succeeded", () => {
    it("opens the main tabs when the user has a username", () => {
      expect(route({ profile: "has-username", me: "success" })).toBe("main");
    });

    it("asks for profile setup when the username is empty", () => {
      expect(route({ profile: "no-username", me: "success" })).toBe("setup");
    });
  });

  describe("/me has not answered yet", () => {
    it("waits (the neutral loader) when nothing is known", () => {
      expect(route({ profile: "unknown", me: "pending" })).toBe("bootstrapping");
    });

    it("waits when the cached profile has no username yet", () => {
      expect(route({ profile: "no-username", me: "pending" })).toBe("bootstrapping");
    });
  });

  describe("/me failed", () => {
    it("opens the main tabs on a network error with no cached profile", () => {
      expect(route({ profile: "unknown", me: "failed" })).toBe("main");
    });

    it("opens the main tabs on a 401 with no cached profile (the auth layer signs out if the session is dead)", () => {
      expect(route({ profile: "unknown", me: "failed" })).toBe("main");
    });

    it("keeps a profile that is known to have no username on setup", () => {
      expect(route({ profile: "no-username", me: "failed" })).toBe("setup");
    });

    it("never sends a signed-in user to sign-in", () => {
      for (const profile of ["has-username", "no-username", "unknown"] as const) {
        for (const me of ["pending", "success", "failed"] as const) {
          expect(route({ profile, me })).not.toBe("auth");
        }
      }
    });
  });

  describe("right after a sign-in (the server's onboarded flag)", () => {
    it("goes straight to setup for a user the server says is not onboarded, even when /me failed or is pending", () => {
      for (const me of ["pending", "failed"] as const) {
        expect(route({ profile: "unknown", me, signIn: "not-onboarded" })).toBe("setup");
      }
    });

    it("still opens the tabs for a user with a username, whatever the flag says", () => {
      expect(route({ profile: "has-username", me: "success", signIn: "not-onboarded" })).toBe("main");
    });

    it("opens the main tabs for an onboarded user whose /me failed", () => {
      expect(route({ profile: "unknown", me: "failed", signIn: "onboarded" })).toBe("main");
    });

    it("waits for /me while it is pending", () => {
      expect(route({ profile: "unknown", me: "pending", signIn: "onboarded" })).toBe("bootstrapping");
      expect(route({ profile: "unknown", me: "pending", signIn: "unknown" })).toBe("bootstrapping");
    });

    it("shows the retry screen when there is no flag and /me failed", () => {
      expect(route({ profile: "unknown", me: "failed", signIn: "unknown" })).toBe("retry");
    });

    it("lets a known profile win over a missing flag", () => {
      expect(route({ profile: "no-username", me: "failed", signIn: "unknown" })).toBe("setup");
      expect(route({ profile: "has-username", me: "failed", signIn: "unknown" })).toBe("main");
    });

    it("never signs a signed-in user out", () => {
      for (const signIn of ["none", "onboarded", "not-onboarded", "unknown"] as const) {
        expect(route({ profile: "unknown", me: "failed", signIn })).not.toBe("auth");
      }
    });
  });
});
