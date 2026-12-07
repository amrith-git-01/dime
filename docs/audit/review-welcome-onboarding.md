# Code review: Welcome, sign-in and onboarding

Date: 2026-12-06. Code: `main` at `c659051` (includes the new Welcome reel). Read-only review; no code changed.

How it was done: three independent Opus reviews in parallel, then the main session checked the top findings in code and merged duplicates.
1. Production quality: skills react-native-best-practices, ts-conventions, review-rubric, severity-scale.
2. Efficiency and accessibility: skills react-native-best-practices, a11y-contrast. Contrast ratios computed from the theme tokens.
3. Compliance, privacy and security: skills secure-coding, react-native-best-practices. Checked against GDPR/UK GDPR, India DPDP, CCPA/CPRA, Google Play policies and OWASP MASVS.

Scope: Welcome (`screens/auth`, `features/onboarding/components/reel`), Google sign-in and session (`features/auth`, `lib/auth`), profile and goal setup (`screens/onboarding`, `features/profile`), routing (`navigation/RootNavigator.tsx`, `resolveRootAppRoute.ts`), first-run work (`App.tsx`, `lib/appBootstrap.ts`, `components/app/AppBootstrap.tsx`, permissions, tour auto-start), and the API behind them (`features/auth`, `user-profile`, `profile-avatar`, `email`).

Paths: `frontend/src/...` and `api/src/...` below. Items already in the audit are not repeated: F-10, F-11, INR hard-coded, goal on device only, P0-1 deletion, P0-2 privacy policy, A-01 to A-07, GL-21 to GL-25, EM-2.

## Verdict

**Not production-ready yet. Changes requested.** No blockers, but **14 major** findings across the three areas. The foundations are solid:
- session storage and refresh rotation;
- Google token verification;
- the SSRF guard on avatar fetches;
- backup rules;
- the reel's UI-thread animation;
- in-context permission prompts.

The gaps are compliance notices and records, a few security edges in sign-in and sign-out, first-session setup that never runs, accessibility of forms and errors, and missing tests.

| Area | Blocker | Major | Minor | Nit |
|---|---|---|---|---|
| Production quality | 0 | 3 | 7 | 5 |
| Efficiency and accessibility | 0 | 6 | 7 | 3 |
| Compliance, privacy, security | 0 | 5 | 8 | 3 |
| **After merging duplicates** | **0** | **14** | **19** | **11** |

## Major findings (fix before launch)

### Compliance, privacy and security

| ID | Finding | Where | Rule | Fix | Status |
|---|---|---|---|---|---|
| R-01 | **A first sign-in links to an existing account by email.** `email_verified` is checked, but a reassigned Workspace address or a re-registered domain gets a new Google `sub` with the same email and lands in the old user's account with all their financial data. | `api/src/features/auth/service.ts:123-130`, `repository.ts:22-30` | MASVS-AUTH, GDPR Art. 32; Google: key on `sub`, not email | Remove the link-by-email branch (the Supabase-era users are test data). Add a test: a second `sub` with the same email gets its own account. | Confirmed |
| R-02 | **Sign-out with an expired access token leaves the refresh token and the push token live.** The session is cleared first, then cleanup calls go out with the old token, get 401, and the client treats that as success. The device keeps receiving the previous user's spending pushes. | `frontend/src/features/auth/hooks/useSignOut.ts:22-45`, `lib/auth/session.ts:242-262` | GDPR Art. 5(1)(f), MASVS-AUTH | Get a fresh access token before `clearSession()`. Better: let `/auth/sign-out` authenticate with the refresh token and delete the push token in the same call. | Confirmed (only when the 1 h access token has expired) |
| R-03 | **Data is processed before any notice.** No terms or privacy link exists. The user row and email are created at the first tap, and the welcome email goes to Brevo from the first `GET /me`, before onboarding finishes. | `screens/auth/AuthScreen.tsx`, `api/src/features/user-profile/service.ts:37-55` | GDPR Art. 13, DPDP s.5, Play User Data | Add the approved terms line (needs policy pages), record `terms_version`, `privacy_version` and `accepted_at` at sign-in, and send the welcome email after `PUT /me/profile` instead. | Confirmed |
| R-04 | **Email digests are on by default.** This contradicts the audit's GL-24 assumption that they are opt-in. | `api/migrations/0001_init.sql:134-135`, `user-settings/repository.ts:30-53`, `frontend/.../settingsApi.ts:56` | GDPR/ePrivacy, UK PECR, DPDP s.6, CAN-SPAM (if marketing) | Lawyer decides service vs marketing first. If opt-in: default 0 for new users, record the opt-in time, and offer it in the app. Correct GL-24. | Confirmed |
| R-05 | **The user's internal ID goes to DiceBear** (a third party) as the avatar seed on every render when no avatar is stored, together with the device IP. | `frontend/src/features/profile/profileDisplay.ts:28,38-40` | Play Data Safety ("shared"), GDPR Art. 13 and 28 | Generate avatars on the device (`@dicebear/core`), or at least use a random stored seed. Disclose any remaining fetch. | Confirmed |

### Production quality

| ID | Finding | Where | Fix | Status |
|---|---|---|---|---|
| R-06 | **First-session setup never runs after a fresh sign-in.** Timezone sync, push registration, the reminder schedule and prefetch run only at cold start with a stored session. A new user's timezone stays empty and the server falls back to IST, including for the budget saved during setup. A second user signing in on the same device gets none of it until restart. | `components/app/AppBootstrap.tsx:25-39`, `lib/appBootstrap.ts:219-259` | Run this work when the signed-in user changes (subscribe to the auth store, once per user id). Add a test for sign-in after first layout. | Confirmed |
| R-07 | **A new user whose first `/me` fails is sent to Home without a profile**, then pulled to setup by a refetch about 30 s later, losing any open form and the tour. The fallback is right for returning users and wrong for a sign-in that just happened. | `navigation/resolveRootAppRoute.ts`, `features/profile/hooks/useCurrentUserProfileQuery.ts:15-19` | Have `POST /auth/google` return `onboarded`, or hold on a bootstrapping screen with Retry for fresh sign-ins. | Confirmed |
| R-08 | **The riskiest paths have no tests:** `useGoogleSignIn` (cancel, errors, gate release), `useProfileSetupScreenModel` (call order, each failure, Skip after failure, Back, double submit), and the `RootNavigator` gating. | `features/auth/hooks`, `screens/onboarding` (no `__tests__`) | Hook tests with mocked Google, session and API; one navigator test with seeded stores. | Confirmed |

### Accessibility (WCAG 2.2 AA)

| ID | Finding | Where | Fix | Status |
|---|---|---|---|---|
| R-09 | **The Welcome reel moves forever with no visible pause** (WCAG 2.2.2, Level A). Only Reduce Motion and TalkBack users are covered; a long-press is the only pause. Tapping a chevron doesn't stop auto-advance. | `reel/reelLogic.ts:207-209`, `useReelController.ts:76,158-163` | Add a Pause/Play button next to the chevrons, and stop auto-advance after any manual navigation (or after one full loop). This adds a third button to the approved chevron design. | Confirmed |
| R-10 | **Text fields have no accessible name;** TalkBack reads the Username field as "Edit box". This affects every form in the app. | `components/ui/TextField/TextField.tsx:59-111` | Pass the visible label as `accessibilityLabel` in the shared component, and the error as the hint. | Confirmed |
| R-11 | **Sign-in and setup errors are never announced** (WCAG 4.1.3, 3.3.1). | `screens/auth/AuthScreen.tsx:91-93`, `ProfileGoalStep.tsx:76`, `TextField.tsx:140-141` | One shared `FormError` with a live region and role alert; announce on iOS. | Confirmed |
| R-12 | **Hint and subtitle text is 2.25:1 contrast in light mode** (needs 4.5:1). | `ProfileSetupEditor.tsx:370-376`, `ProfileGoalStep.tsx:118-123`, `ProfileAvatarEditor.tsx:186-193` | Use `colors.inkSoft` (about 5.6:1); keep `inkFaint` for placeholders only. | Confirmed (computed) |
| R-13 | **Font scaling is capped or truncated** (WCAG 1.4.4): the subhead stops at 130%, the reel caption is one line, and hints and goal chips truncate or shrink. Welcome can't scroll, so removing the caps alone would push the Google button off small phones. | `AuthScreen.tsx:40,80,85`, `FeatureReel.tsx:184-185`, `ProfileAvatarEditor.tsx:133-135`, `ChecklistRow.tsx:372`, `SegmentChip.tsx:58` | Lift the caps (headline at most 1.5), make the bottom block scroll, allow 2-3 lines, size the reel chrome from the font scale. | Confirmed (the clipping risk is inferred) |
| R-14 | **A "username taken" error shows on the goal step,** away from the field, while the username step still says "Looks good". | `screens/onboarding/ProfileSetupScreen.tsx:17`, `useProfileSetupScreenModel.ts:153-188` | Superseded by the approved Setup redesign (a display name, no uniqueness). Until then, route field errors back to the field. | Confirmed |

## Minor findings (fix soon)

| ID | Finding | Where | Fix |
|---|---|---|---|
| R-15 | Google sign-in has no in-flight guard. A double tap can clear the gate while the first sign-in runs, and leaves a stray error on screen. | `features/auth/hooks/useGoogleSignIn.ts:29-55` | Return early if the gate is already pending; treat `IN_PROGRESS` as a cancel. |
| R-16 | Finishing setup isn't re-entrant safe. A double tap runs two saves. Each retry re-uploads the avatar. Skip after a failed Continue keeps the goal and budget. | `useProfileSetupScreenModel.ts:70-131` | A ref guard, upload once per seed, clear the goal on Skip. |
| R-17 | Hardware Back stays live while saving and can start a sign-out mid-save. The save's success then writes the profile back to disk after sign-out. | `useProfileSetupScreenModel.ts:43-58`, `useSaveProfileMutation.ts:57-61` | Ignore Back while busy; skip cache writes when the user id no longer matches. |
| R-18 | A failed budget save during setup is swallowed with no report. | `useProfileSetupScreenModel.ts:94-96` | `reportError` in the catch. |
| R-19 | The server accepts any username and any `avatar_url`. Usernames with spaces, emoji or control characters pass; avatar URLs can be any scheme or host, stored and rendered. | `api/src/features/user-profile/schemas.ts:13-15, 89-93` | Validate the name in Zod (per the new display-name rules); accept only this Worker's `/media/avatars/<userId>/` URLs. |
| R-20 | API responses aren't validated at runtime; the session guard is duplicated. | `features/profile/api/meApi.ts`, `lib/api/uploadProfileAvatar.ts`, `lib/auth/session.ts:112-121`, `authStorage.ts:127-136` | Zod schemas for the session and `/me`, parse at the boundary. |
| R-21 | Sign-in and refresh are rate-limited per IP (60 per minute), which carrier NAT will hit as users grow. | `api/src/core/rate-limit.ts:19`, `auth/routes.ts:15,20` | A separate auth limiter; key refresh by the token hash. |
| R-22 | No nonce on Google sign-in; a leaked ID token can be exchanged within its hour. | `App.tsx:54-56`, `auth/service.ts:37-42` | A server-issued single-use nonce, verified on the server. |
| R-23 | Access tokens stay valid up to 1 h after sign-out or revoke, and carry the email. | `api/src/core/auth.ts:30,58-83`, `auth/service.ts:92` | 15-minute TTL or a `sid` check on sensitive routes; drop the email claim. |
| R-24 | Sessions have no absolute lifetime; a refreshed family lives forever. | `api/src/features/auth/service.ts:13,73-80,190-200` | Cap families at about 180 days. |
| R-25 | No strength check on `AUTH_JWT_SECRET`. | `api/src/core/env.ts:49` | `min(32)`, fail closed. |
| R-26 | Abandoned sign-ups and old emails are kept forever. | `api/src/features/jobs/purge.ts:25-35`, `auth/repository.ts:50-60` | Purge never-onboarded users after 30 days; drop or update `auth_identities.email`. |
| R-27 | Uploaded avatars would be public for a year with EXIF intact (latent: only DiceBear PNGs today). | `profile-avatar/service.ts:18-27`, `media/routes.ts:19-20` | Re-encode on upload, shorter cache, purge on deletion. |
| R-28 | Error contexts include user IDs, which reach Sentry once it's wired (A-02). | `lib/appBootstrap.ts:82-93` | `sendDefaultPii: false` and a redacting `beforeSend`. |
| R-29 | The budget scene re-renders on every frame for about 1.8 s per loop, and two scenes animate `width`/`height` (layout every frame). | `reel/scenes/BudgetScene.tsx:34-51`, `QuickAddScene.tsx:50-92` | Quantise the counters to about 30 steps; animate `scaleX` and `translateY` instead. |
| R-30 | The reel starts playing under the splash, so users join scene 1 part-way and the UI thread animates unseen frames at startup. | `App.tsx:128-132`, `useReelController.ts:51` | Pause the reel until the splash has revealed. |
| R-31 | A failed DiceBear load shows an empty circle with no fallback. | `components/profile/ProfileAvatarEditor.tsx:94-99` | Placeholder and `onError` initials. |
| R-32 | Sign-in error text is 4.43:1 on the light page (needs 4.5:1). | `screens/auth/AuthScreen.tsx:169-175` | Darken the light `danger` token slightly. |
| R-33 | The checklist's open ring is 2.5:1 (needs 3:1 for UI parts). | `features/onboarding/components/ChecklistCheck.tsx` | `inkSoft`, 2 px. |

Also minor: the username field lacks `maxLength`, `returnKeyType` and autofill hints (`ProfileSetupEditor.tsx:300-310`; moot after the redesign), and TalkBack may announce reel navigation twice (`FeatureReel.tsx:146-189`, inferred, needs a device check).

## Nits

- Dead code: `normalizeLocalFileUri`, `uploadProfileAvatarFromFile`, `isLocalImageUri`, the re-export shims `reelEnvironment.ts` and `useClockValue.ts`, and an unreachable catch in `useConfirmSignOut.ts:35-40`.
- Duplicated username validation (`hooks/useProfileSetup.ts` vs `features/settings/utils/validateUsername.ts`); profile API calls in `lib/api` instead of `features/profile/api`.
- Goal chips stay pressable while saving (`ProfileGoalStep.tsx:57-62`).
- `reportError(fontError)` runs in the render body (`App.tsx:220-221`).
- Four separate MMKV instances for `dime-onboarding`.
- Reduce Motion starts as `false` for a frame (`hooks/useReduceMotion.ts:87`).
- No announcement when the avatar refreshes.
- The comment says a 32-byte key, but the key is 16 bytes (`lib/auth/authStorage.ts:19-24`; strength is fine).
- Raw Google SDK error text shown to users (`useGoogleSignIn.ts:17-21`).
- The welcome email's unsubscribe header covers only the weekly digest.

## Checked and fine

- **Session:** persisted before it is exposed, single-flight refresh, refresh tokens stored hashed with rotation and reuse detection, the MMKV key in SecureStore, a restored install wipes the auth store.
- **Google token checks:** RS256, issuer, audience, expiry and `email_verified`. Only `sub` and email are stored; no name or photo.
- **Avatar fetch from URL:** https only, host allowlist, no redirects, timeout, size cap, magic bytes. Safe from SSRF.
- **Backups:** `allowBackup=false`, and SecureStore is excluded from device transfer.
- **Third parties:** no analytics or ad SDKs, no AD_ID. Permissions are asked in context only.
- **Reel:** UI-thread clock, paused when hidden, backgrounded or under Reduce Motion. Timers and listeners are cleaned up. The new chevrons have 44 dp targets.
- **Welcome email:** sent once, HTML escaped, failures release the claim.

## Needs a lawyer, not code

1. Are the weekly and monthly digests and the welcome email service messages or marketing (PECR/ePrivacy, CAN-SPAM, DPDP)? This decides R-04.
2. Lawful basis per purpose (core features, digests, AI processing, reminders); DPDP notice content, a grievance officer, and whether a Consent Manager applies.
3. Minimum age and whether a statement is enough.
4. The privacy policy and Data Safety inventory for this flow:
   - Collected: email, user ID, name, avatar, timezone, push token.
   - Shared with: Google, Cloudflare, Brevo, DiceBear and Expo Push Service. Expo's servers carry spending pushes, so Expo is a processor.
5. Published retention periods, and re-consent rules when the terms change.

## Suggested fix batches

1. **Security and compliance code (now):** R-01, R-02, R-05, R-19, R-25, R-26. None needs a lawyer.
2. **First-session correctness:** R-06, R-07, R-15 to R-18, with the R-08 tests.
3. **Accessibility foundation:** R-10, R-11, R-12, R-13, R-32, R-33. Most fixes land in shared components, so they help every screen, and they fit the WS3 design-foundation step.
4. **Welcome follow-up:** R-09 (pause button), R-29, R-30.
5. **Legal-dependent:** R-03 and R-04, after the lawyer answers 1-4 and the policy pages exist.
6. **Onboarding redesign (approved):** removes R-14, the username rules and the goal-step items.
7. **Session hardening (later):** R-21 to R-24, R-27, R-28.
