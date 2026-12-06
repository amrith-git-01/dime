# Dime frontend: entry, auth, onboarding, tours, Home, notifications, widget, cross-cutting

Repo: `C:\Dime` (branch main, HEAD 4394f94). Date: 2026-12-06. Read-only. No repo file edited.
Builds on `C:\Dime\docs\audit\phase1-frontend-flows.md` (findings F-01 to F-24 are referenced by ID, not repeated).
Method: Grep and Read over `frontend/src`, `frontend/App.tsx`, `frontend/index.js`, `frontend/app.json`, `frontend/app.config.js`, `api/src/features/{auth,user-profile,user-settings,onboarding,profile-avatar,notifications,email}`, `api/migrations/0001_init.sql`.
Code graph: not used (no `graphify-out/`; 50+ files, but the question is behavioural and was answered from source).
Labels: "Confirmed" = read in source at the cited line. "Observation" = neutral note, not a confirmed bug. "Not verified" = needs a device or a library doc check.

---

## New user journey, step by step, from first install

Walk-through as a brand-new Android user (the app ships Android; iOS is not in scope per handover docs).

### 1. First launch: splash, OTA check, what loads
- **Native splash** stays up until the app is ready. `App.tsx:105-118` hides it once fonts and layout are ready, bootstrap and the first shell are ready, and a minimum display time has passed. Minimum 800 ms (`frontend/src/constants/splash.ts:12`). Safety cap 8 s (`constants/splash.ts:19`, used in `components/app/splashRevealDelay.ts:13-24`). Once revealed, a module latch means it never comes back (`App.tsx:~70`).
- **Font failure** shows plain text "Could not load fonts. Close and reopen the app." (`App.tsx:~227`), and the splash is hidden (`App.tsx:216`).
- **OTA update check:** `frontend/app.json:125-141` configures expo-updates with a self-hosted manifest URL (`/api/v1/updates/manifest`), `checkAutomatically: "ON_LOAD"`, `fallbackToCacheTimeout: 5000`, channel `production`, and `runtimeVersion` policy `appVersion`. `app.config.js:53-58` can override the URL with `EXPO_PUBLIC_UPDATES_URL`. No custom update-check code exists in `src`. The only use is the Settings version label (`screens/settings/SettingsScreen.tsx:30-32`), which reads `Updates.updateId` and shows "built-in" or "update xxxxxxxx".
- **Not verified:** what `ON_LOAD` plus a 5 s fallback does to launch timing. Context7 is not available in this session, so this is from config names only.
- **What loads:** `RootNavigator` mounts; the auth store has no session, so the root route is `auth` (see step 2). Realtime and sync hooks are mounted at the root (`navigation/RootNavigator.tsx:50-60`).

### 2. First screen shown and why
- **Auth screen (Welcome)**, shown because `resolveRootAppRoute` returns `auth` when `signedIn` is false (`navigation/resolveRootAppRoute.ts:17-23`). `signedIn` means `userId !== undefined` (`navigation/RootNavigator.tsx:~40`).
- The screen is `screens/auth/AuthScreen.tsx`:
  - Logo, looping feature reel (`AuthScreen.tsx:57-64`, `features/onboarding/components/reel/FeatureReel.tsx`). Six scenes, 3.5 s each (`reelLogic.ts:20`), captions "Just say it", "Snap the receipt", "Add it in seconds", "Know what's left", "See where it went", "Ask anything" (`reelLogic.ts:6-12`).
  - Headline "Know where every rupee goes" and subhead "Log it in seconds. Watch your month take shape." (`AuthScreen.tsx:77-87`).
  - One button "Continue with Google" (`AuthScreen.tsx:95-108`), with loading state and error line (`AuthScreen.tsx:91-93`).
- No separate onboarding carousel exists. The reel is the only welcome content, and it is used only on this screen (`grep "<FeatureReel"`).

### 3. Google sign-in
- **Button:** "Continue with Google" (step 2).
- **Flow:** `features/auth/hooks/useGoogleSignIn.ts:27-55`. Sets the global "Google auth pending" gate, which keeps the route on `auth` while sign-in runs (`RootNavigator.tsx:72-74`). Calls `GoogleSignin.hasPlayServices()`, then `GoogleSignin.signIn()`. The account chooser is the native Google SDK sheet; the app has no custom picker.
- **Cancel:** silent, nothing shown (`useGoogleSignIn.ts:34-37`, `isSignInCancelled` at `:13`).
- **What the app sends:** `POST /api/v1/auth/google` with JSON `{ id_token }` (`lib/auth/session.ts:129-141`, route at `api/src/features/auth/routes.ts:15`).
- **Error copy:** 5xx or 429 gives "Sign-in is unavailable right now. Try again." (`session.ts:~133`). A rejected token shows the server `detail` or "Couldn't sign in with Google. Try again." (`session.ts:~138`). A network failure shows "Can't reach the server. Check your connection." (`session.ts:~97`).
- **Storage:** the session is written encrypted to MMKV (AES-256). The key lives in `expo-secure-store` (`lib/auth/authStorage.ts:24-50`), and it is committed before it is exposed (`session.ts:~70`).

**Backend (`api/src/features/auth/service.ts:111-152`):**
1. Verifies the Google ID token against Google's JWKS, issuers and client IDs (`service.ts:17-46`).
2. Looks up the identity `(google, sub)` (`repository.ts:13`).
3. If none: links to an existing user with the same email (`repository.ts:50` `linkIdentity`), otherwise creates a `users` row and an `auth_identities` row in one transaction (`repository.ts:33-48`). A concurrent first sign-in is handled (`service.ts:131-139`).
4. Inserts an `auth_sessions` row (refresh hash, family id) and returns `access_token` (HS256 JWT, 1 h, `service.ts:12`) and `refresh_token` (60 days, `service.ts:13`).
- **Does not** create a `user_settings` row, a profile, or a username. The `user_settings` row is created lazily on first settings read (`api/src/features/user-settings/service.ts:12` calls `insertDefaults`, `repository.ts:47`).
- **Default categories:** not copied per user. `api/migrations/0001_init.sql:37` seeds system categories with `is_system = 1` and `user_id = NULL`, so every user sees the same set. Custom categories are per user.
- **New versus returning:** there is no "is new" flag. The app asks `GET /api/v1/me`. A row with `username` null is "not onboarded" (`api/src/features/user-profile/service.ts:12-20`). The client then routes to setup (`resolveRootAppRoute.ts:26-33`).
- **Welcome email:** sent in the background from `GET /me` for a not-yet-onboarded account (`user-profile/service.ts:40-52`). It is guarded once per user (`email/service.ts:94-98`, `email_sends`).

### 4. Onboarding screens after sign-in (profile setup)
Route: `ProfileSetup` (`RootNavigator.tsx:98-104`), chosen when `/me` succeeds with no username (`resolveRootAppRoute.ts:29-33`). Gesture back is disabled on this route.

While `/me` is in flight, the root shows a neutral spinner (`RootNavigator.tsx:35-43`, route `bootstrapping`, `resolveRootAppRoute.ts:29`).

**Step 4a. "Almost there" (profile)** `features/profile/components/bento/ProfileSetupEditor.tsx:63-66`
- Subtitle "Pick a generated avatar and a username."
- Avatar: a random DiceBear "adventurer" avatar (`hooks/useProfileSetup.ts`, `lib/avatar/dicebearAdventurerNeutralUrl`). A refresh control gives a new one (`ProfileSetupEditor.tsx:73`, `onRefreshRandom`).
- Username field, label "Username", counter "n/20" (`ProfileSetupEditor.tsx:55, 81-86`).
- Validation copy (`hooks/useProfileSetup.ts:17-33`): empty "Enter 3–20 characters."; under 3 "At least 3 characters."; over 20 "At most 20 characters."; bad characters "No spaces or special characters."; valid "Looks good." Rule is `[a-zA-Z0-9_]{3,20}`.
- Buttons: "Sign out" (secondary, opens confirm) and "Continue" (disabled until the username is valid, `useProfileSetupScreenModel.ts:~160`).
- Server errors are not shown on this step: the screen passes `fieldError={null}` (`screens/onboarding/ProfileSetupScreen.tsx:17`). Audit F-11 covers this.
- Hardware Back on this step opens the "Sign out?" confirm (`useProfileSetupScreenModel.ts:45-53`). It does not go back to the previous screen; the only way out is sign-out.

**Step 4b. "What do you want from Dime?" (goal)** `features/profile/components/bento/ProfileGoalStep.tsx:47-50`
- Subtitle "This only decides what we show first. You can change anything later."
- Three goal options (`features/onboarding/utils/goalInput.ts`, `GOAL_OPTIONS`): "Track spending", "Stick to a budget", "Save for something".
- If "Stick to a budget" is chosen, an optional field "Monthly budget in ₹ (optional)", placeholder "For example 30000", digits only, up to 8 digits (`ProfileGoalStep.tsx:65-75`, `goalInput.ts:sanitizeBudgetInput`).
- "Back" returns to step 4a (`useProfileSetupScreenModel.ts:~113`, `handleGoalBack`).
- "Continue" is disabled until a goal is picked (`ProfileGoalStep.tsx:90`). It shows loading while saving.
- "Skip for now" (ghost button, `ProfileGoalStep.tsx:96`) saves the profile without storing a goal or budget.

**What "Continue" or "Skip" does** (`useProfileSetupScreenModel.ts:70-111`, `handleFinish`):
1. Always uploads the avatar first: `POST /api/v1/profile/avatar/from-url` with the DiceBear URL (`lib/api/uploadProfileAvatar.ts:24`, route `api/src/features/profile-avatar/routes.ts:50`, host allowlist `api/src/core/env.ts:56`). The upload runs even if the user never touched the avatar (audit F-10).
2. Stores the goal on the device only (`setStoredGoal`, MMKV key in `lib/onboarding/goalStorage`). It is not sent to the server.
3. If a budget was typed, `PATCH /api/v1/budget` (`features/budgets/api/budgetsApi.ts:30`). A failure is swallowed; the amount stays stored and the budget screens offer it again.
4. Saves the profile: `PUT /api/v1/me/profile` with username, currency `INR`, avatar (`features/profile/hooks/useSaveProfileMutation.ts`). On success, the root route becomes `main` because `has-username` wins (`resolveRootAppRoute.ts:26`).

**Failure cases**
- **Avatar upload fails** (offline, timeout, 4xx or 5xx): the whole finish stops. The error text appears on the goal step (`fieldError`, `useProfileSetupScreenModel.ts:~125`). Nothing is saved, and the goal is not stored (it is stored after the upload). Retry by tapping Continue or Skip again.
- **Network drops during the budget step:** the budget error is swallowed; the profile save then fails with the normal error line.
- **Username taken or rejected by the server:** `saveProfileMutation` error appears only on the goal step (the profile step has no error line by design, see F-11).
- **Back on the goal step:** returns to the profile step, keeping the username and avatar.
- **Hardware Back on the profile step:** sign-out confirm, "Sign out?" with "Cancel" and "Sign out" (`ProfileSetupScreen.tsx:43-47`).

**Observations**
- The goal is device-only (`lib/onboarding/goalStorage`). On a second device it is gone, and the "What do you want from Dime?" choice is not editable anywhere I could find. The copy promises "You can change anything later" (not verified for the goal itself).
- Skip still runs the avatar upload, so a flaky network blocks even Skip (F-10).

### 5. Permission prompts: when each is asked, and what denial does
No permission is requested at app launch. `lib/appBootstrap.ts:237` says so explicitly ("never at launch"). The app only checks whether notifications are already granted.

| Permission | When it is asked | Reason copy shown first | On denial |
|---|---|---|---|
| Notifications | After the first budget, recurring item or reminder save (`features/budgets/hooks/useBudget.ts:36`, `useCategoryBudgetMutations.ts:24`, `features/recurring/hooks/useRecurringMutations.ts:19`, `features/reminders/hooks/useReminderMutations.ts:24`). Once per device, only while the system dialog is still undetermined (`features/onboarding/utils/askNotificationsInContext.ts`, flag in `lib/onboarding/permissionPromptStorage`). Also when the user turns on push in Settings (`features/settings/utils/syncExpoPushToken.ts:114`). | Alert "Allow notifications?" with "Not now" and "Allow". Budget reason: "Get a heads-up when you're close to your monthly budget." | Silent. Dime remembers it asked. Settings → Notifications keeps the toggle, and turning it on asks again only if the system still allows a prompt. |
| Camera | First receipt scan (`features/transactions/hooks/useReceiptCameraTransaction.ts`). | Alert "Camera": "Dime needs the camera to read your receipt." with "Not now" and "Continue" (`features/onboarding/utils/permissionReasonAlert.ts`). | Alert with no Settings button (audit F-08). Not verified on device. |
| Microphone | First voice capture (`features/transactions/hooks/useVoiceCaptureSession.ts`). | "Microphone": "Dime needs the microphone to hear your expense." | Same as camera (F-08). |
| Photos (gallery, widget gallery) | System picker, via `expo-image-picker` library (`app.json:86` `photosPermission` text). | None. | Not traced. |

Permission copy in the Android manifest config: `app.json:86-93` (`photosPermission`, `cameraPermission`, `microphonePermission`).

### 6. Landing on Home for the first time
Route: `Main` → `MainTabNavigator` → Home tab (`navigation/MainTabNavigator.tsx`). The app's tab bar has four tabs: Home, Transactions, Budgets, Insights.

The first-run order of events:
1. Home loads. The Home query must succeed before anything else starts (`features/appTour/hooks/useAppTourAutoStart.ts:36`).
2. About 600 ms later (`useAppTourAutoStart.ts:13`), the first-run tour auto-starts, once per user. Conditions (`:38-46`): shell ready, splash gone, Home loaded, no modal open, no FAB open, no tour running, not suppressed, and a tab is focused. Seen state is per device (`features/appTour/utils/tourSeen.ts:13-20`).
3. The Get started card stays hidden until the tour is seen (`features/onboarding/hooks/useGetStartedChecklist.ts:~62-70`, `tourPending`).

What the new user sees on Home (default order, `features/home/components/HomeContent.tsx` top comment and `cards` map):
- **Hero "THIS MONTH"** (`features/home/components/HeroMonthCard.tsx:49`). With no budget, the call to action is "Set a budget ›" (`HeroMonthCard.tsx:88`), which opens `EditMonthlyBudget` in create mode (`screens/home/useHomeScreenModel.ts:201-203`).
- **Get started** card (`features/onboarding/components/GetStartedCard.tsx`, see section 3 of the walkthrough below). Six rows, with progress count.
- **Month stats** (income, spent, net): `MonthStatRow` is not pressable.
- **Upcoming:** hidden entirely when there are no entries (`features/home/components/HomeUpcomingSection.tsx:49-51` returns null). A new user does not see it.
- **Top categories:** empty state from `emptyStateCopy.homeCategories` (`HomeCategoriesSection.tsx:57-60`).
- **Recent transactions** empty state: headline "Tap + or just say it", subtext "Add what you spent by hand, or tap the mic and say “250 for lunch”.", actions "Add expense" and "Say it" (`components/shared/emptyStateCopy.ts:7-13`, `features/home/components/HomeRecentSection.tsx:59-66`).

Tour content and sample data are in section 4.

### 7. First transaction: the shortest path
Shortest path, two taps from Home:
1. Tap the centre + (FAB) on the tab bar. The radial menu opens (`components/navigation/DimeTabBarFabActions.tsx:138`, label "Add transaction manually").
2. Tap "Add transaction manually" (`DimeTabBarFabActions.tsx:142-146`). Opens `ManualAddTransaction` (`features/transactions/components/bento/ManualAddTransactionEditor.tsx`).
3. Type the amount (decimal pad, autofocus, `ManualAddAmountSection.tsx:99-108`). Optional category chip (for expenses, not required), counterparty, note, date (defaults to today; Android date dialog).
4. Tap Save. Success: toast. Offline: "Saved offline" toast and the entry sits in the outbox (`useManualAddTransactionScreenModel.ts:~244-258`).

Other entry points for the same action, from Home's empty state: "Add expense" (recent-empty card) and "Say it" (voice). From the Get started card: "Log your first expense" (`GetStartedCard.tsx:67-68`, opens manual add), "Try voice or scan" (`:70-71`).

The first-run tour walks the same path (section 4).

Shortest path observation: the tour's `firstExpense` steps point at the + button and the manual option, so the first tour and the Get started card both teach this path.

---

## Returning user

**Reinstall.** Expected Android behaviour: app data is removed, so the encrypted session (`dime-auth-encrypted` MMKV plus the SecureStore key) and all on-device MMKV stores are gone. The user signs in again with Google and lands on Home (`/me` has a username). Local-only data (the outbox and unsynced entries, device flags) is lost. Not verified on device.

**Sign in on a new device.** Same flow as step 3. `findIdentityUser` returns the existing user (`api/src/features/auth/service.ts:123`), `/me` returns a username, and the route is `main`. Device-local state starts empty:
- The first-run tour is treated as unseen on this device, so it auto-starts again (`tourSeen.ts` reads per-device MMKV `dime-onboarding`, `lib/onboarding/appTourStorage.ts:4`). Observation.
- The Get started card's "Hide" and "retired" flags are per device (`lib/onboarding/checklistStorage.ts`), so a hidden card comes back. Observation.
- Server-side progress (`GET /api/v1/me/onboarding-progress`, `api/src/features/onboarding/routes.ts:13`) still marks finished items done, so the checklist reflects the account.
- The goal and monthly budget choice from onboarding are device-only (step 4). The budget itself is server-side and shows up.

**Session expiry.** Access token: 1 h (`api/src/features/auth/service.ts:12`). The client refreshes when less than 60 s is left (`lib/auth/session.ts:11`, `REFRESH_BUFFER_MS`), and also on a 401 (`lib/api/dimeApi.ts:~244`, interceptor; `refreshSession` at `session.ts:184`). Refresh token: 60 days (`service.ts:13`), rotated on every refresh, with a 30 s replay grace (`service.ts:15`).
- **Refresh rejected (401):** the session is cleared (`session.ts:~166`), the auth store emits null (`stores/authSessionStore.ts:20-22`), and the root route becomes `auth` (`RootNavigator.tsx:96`). The Welcome screen shows no reason (`AuthScreen.tsx:91` shows only `googleError`). The local wipe removes the outbox too (`lib/userTransitionWipe.ts`). Audit F-04 covers this.
- **Refresh fails for network reasons (5xx, 429, timeout):** the session is kept and the caller retries (`session.ts:~164-170`, `AuthNetworkError`).

**Sign out and sign back in.**
- Entry: Settings → Sign out (`screens/settings/SettingsScreen.tsx:141-145`), or "Sign out" on the profile setup step.
- Confirm: `features/auth/hooks/useConfirmSignOut.ts:16-24` names unsynced entries: "1 unsynced entry" or "N unsynced entries" (`signOutConfirmMessage`, `:17-22`).
- Action (`features/auth/hooks/useSignOut.ts:16-56`): clears the local session first, so the UI leaves signed-in state even offline. Wipes the user's data (`lib/userDataWipe.ts`, outbox included). Then fire-and-forget: remove the push token (`syncExpoPushTokenForUser(false)`), `POST /api/v1/auth/sign-out` with scope `local` (`session.ts:242`, 4 s timeout). It also cancels the daily expense reminder schedule and calls `GoogleSignin.signOut()`.
- Sign back in: the Welcome screen again. The route is `main` or `setup` depending on `/me`.

---

## 1. App start and routing

**Purpose:** decide, on every launch and after every auth change, which root screen shows.

**Entry points:** app launch; the auth store changing; `/me` resolving (`navigation/RootNavigator.tsx:45`).

**Routes** (`navigation/RootNavigator.tsx:93-107`): `Bootstrapping` (spinner), `Auth`, `ProfileSetup`, `Main` (`MainStackNavigator`). Types: `navigation/types.ts:24-158`.

**Decision table** (`navigation/resolveRootAppRoute.ts:17-33`, computed in `RootNavigator.tsx:72-78`):
1. No session → `auth`.
2. Google sign-in in flight → `auth` (`RootNavigator.tsx:73`).
3. Profile known to have a username (from `/me`, or the cached profile only if its id matches the session user, `RootNavigator.tsx:~60`) → `main`.
4. `/me` still pending and no profile → `bootstrapping`.
5. Profile has no username → `setup`.
6. Anything else (including `/me` failed with nothing cached) → `main`.

**Observation:** rule 6 means a brand-new account whose `/me` fails (offline right after sign-in) lands on the tabs, not on setup. The file comment (`resolveRootAppRoute.ts:8-13`) says this is deliberate. Its consequence is that the user sees Home with no username until a later `/me` succeeds.

**States:** bootstrapping spinner (`RootNavigator.tsx:35-43`, labelled "Loading"); no error screen for `/me` failure (falls through to main).

**Key files:** `navigation/RootNavigator.tsx:45-107`, `navigation/resolveRootAppRoute.ts:17-33`, `navigation/MainTabNavigator.tsx:124` (`useAppTourAutoStart`), `App.tsx:105-118, 216`, `components/app/AppBootstrap.tsx:27-43` (prefetches sibling tab queries after first layout, for signed-in users).

**Backend:** `GET /api/v1/me` (`api/src/features/user-profile/routes.ts:18`).

**Observations:** the splash and root route are both gated on `/me`. The splash safety cap (8 s) can release before `/me` finishes when offline, and the route then falls back to the cached profile or `main`.

---

## 2. Auth

**Purpose:** sign the user in with Google and keep the session alive.

**Entry points:** `Auth` route (no session), and root re-routing on session loss.

**Screens:** `screens/auth/AuthScreen.tsx` (176 lines). No separate sign-in or email screen.

**Flow:** see "New user journey" step 2 and 3, and "Returning user" for expiry and sign-out.

**States:**
- Loading: button shows loading ("Signing in" per audit), `model.googleLoading` (`AuthScreen.tsx:99`).
- Error: one line under the button (`AuthScreen.tsx:91-93`). Messages in step 3 above.
- Offline: "Can't reach the server. Check your connection." (`session.ts:~97`).
- Cancel: no message (`useGoogleSignIn.ts:34-37`).
- Expiry: no message (F-04).

**Key files:** `features/auth/hooks/useGoogleSignIn.ts:27-55`, `lib/auth/session.ts:129-141` (sign-in), `:147-205` (refresh, single-flight), `:242` (sign-out remote), `lib/auth/authStorage.ts:24-50`, `features/auth/hooks/useSignOut.ts:16-56`, `features/auth/hooks/useConfirmSignOut.ts:16-24`, `stores/googleAuthGate.ts`, `stores/authSessionStore.ts`.

**Endpoints:** `POST /api/v1/auth/google` (`routes.ts:15`), `POST /api/v1/auth/refresh` (`routes.ts:20`), `POST /api/v1/auth/sign-out` (`routes.ts:25`, needs auth). All rate-limited with `WRITE_LIMITER`.

**Observations:**
- Sign-out confirm warns about unsynced entries, expiry does not (F-04).
- Sign-out loading flag is set and cleared synchronously, so the button never shows busy (F-12).
- Raw Google SDK error text can reach the user (`useGoogleSignIn.ts:17-22`, F-22).
- Sign-out also removes the Google session on the device, so the next sign-in shows the account chooser again.

---

## 3. Onboarding

**Purpose:** set a username and avatar, pick a goal (optionally a budget), then teach the app through the tour and the Get started card.

**Entry points:** `ProfileSetup` route (step 4 above). Get started card on Home. Widget how-to modal from the card.

**Screens and navigation:**
- Profile setup: `screens/onboarding/ProfileSetupScreen.tsx` (55 lines) with `useProfileSetupScreenModel.ts` (165 lines). Two steps in one route: profile, then goal. Steps are local state, not navigation.
- Get started: `features/onboarding/components/GetStartedCard.tsx` (289 lines) on Home.
- Widget how-to: `features/onboarding/components/WidgetHowToModal.tsx` (modal, 3 steps).

**Get started card (`GetStartedCard.tsx:42`)**
- Title "Get started", count "n of 6 done" (`:101-110`). Six rows in order (`features/onboarding/constants/checklistItems.ts:4-38`):
  1. "Log your first expense": hint "Tap + and add what you spent". Opens manual add.
  2. "Try voice or scan": hint "Say it or snap a receipt". Opens voice.
  3. "Set a monthly budget": hint "See how much is left each month". Opens EditMonthlyBudget (create).
  4. "Add a recurring bill or income": hint "Rent, SIPs and salary, once". Opens Budgets → recurring, subscription kind (`useHomeScreenModel.ts:212-213`).
  5. "Add the home-screen widget": hint "Add an expense from your home screen". Opens the how-to modal.
  6. "Ask Dime AI a question": hint "Ask about your spending in plain words". Opens the AI overlay.
- **Order:** first expense always first; a goal moves one item up. "Stick to a budget" puts the budget item second, "Save for something" puts recurring second (`checklistItems.ts:~30-36`, `GOAL_PRIORITY_ITEM`).
- **Done:** from server progress (`first_expense`, `voice_or_scan`, `budget`, `recurring`, `asked_ai`, `features/onboarding/utils/checklist.ts:33-47`) plus the device widget flag (`hooks/useWidgetAdded.ts`, re-checked on app foreground). Items once seen done stay done (`useGetStartedChecklist.ts:39-60`).
- **Visibility** (`checklist.ts:135-148`, `useGetStartedChecklist.ts:125-130`): hidden while the tour runs or is pending, after Hide, or after retirement. Shown while not all done. When all six are done, "You're a Dime pro" (title) shows for 4 s (`CHECKLIST_PRO_MS = 4000`, `useGetStartedChecklist.ts:29`) and the card retires for good.
- **Footer:** "Take a tour" (opens Settings → Tours, `GetStartedCard.tsx:142-147`, `openToursSettings`) and "Hide" (`:151-156`, device-local).
- Empty and loading: `isChecklistVisible` requires `progress.data` loaded (`useGetStartedChecklist.ts:125`), so the card waits for the server. Error: the card does not show (no error copy).
- Celebrations: a burst when an item turns done while Home is focused and the tour is not running (`useGetStartedChecklist.ts:60-100`).

**Widget how-to modal:** title "Add the Dime widget". Steps: "Long-press an empty spot on your home screen", "Tap Widgets and find Dime", "Drag the 4×3 widget onto your home screen" (`WidgetHowToModal.tsx:9-13`). The check on return is `AppState` change to active (`useWidgetAdded.ts`).

**Reel:** section 2 of the walkthrough above; only on Auth.

**States:** loading (tab skeleton, card waits); error (profile save error line, goal step); offline (avatar upload fails, see step 4).

**Endpoints:**
- `PUT /api/v1/me/profile` (`api/src/features/user-profile/routes.ts:29`)
- `GET /api/v1/me` (`routes.ts:18`)
- `POST /api/v1/profile/avatar/from-url` (`api/src/features/profile-avatar/routes.ts:50`)
- `PATCH /api/v1/budget` (`features/budgets/api/budgetsApi.ts:30`)
- `GET /api/v1/me/onboarding-progress` (`api/src/features/onboarding/routes.ts:13`)

**Key files:** `screens/onboarding/useProfileSetupScreenModel.ts:70-111` (finish), `:45-53` (Back), `features/profile/components/bento/ProfileSetupEditor.tsx:63-91`, `features/profile/components/bento/ProfileGoalStep.tsx:47-96`, `hooks/useProfileSetup.ts:17-33`, `features/onboarding/utils/goalInput.ts`, `lib/onboarding/goalStorage.ts`, `features/onboarding/hooks/useGetStartedChecklist.ts`, `features/onboarding/utils/checklist.ts`, `features/onboarding/constants/checklistItems.ts`.

**Observations:**
- Goal and budget choice are device-only except the budget amount (step 4).
- Avatar upload always runs; Skip is blocked by a failed upload too (F-10).
- Server errors appear only on the goal step (F-11).
- Get started card appears only after the first tour is seen or skipped (`tourPending`, `useGetStartedChecklist.ts:~62`). A user who skips the tour sees the card; one who never reaches the end of Home sees nothing yet.
- No email and password path, no privacy or terms text in onboarding (F-02).

---

## 4. App tours (features/appTour, tourPreview)

**Purpose:** short guided walkthroughs that point at real controls, one per area. Some show sample data when the account is empty.

**Tour list** (`features/appTour/constants/tourRegistry.ts`, `TOUR_ORDER`): 7 tours, in this order.
1. **firstExpense** "Log your first expense" (`constants/firstExpenseTour.ts:12-89`): steps "Welcome to Dime", "Add what you spent" (the + button), "Add it by hand", "You've started tracking!" (Home recent), "You're all set". Auto-starts once. No sample data.
2. **home** "Home" (`constants/tabTours.ts:40`): "Your month at a glance", "Money in, money out", "Bills, before they arrive", "Where it all goes", "Open a payment", "All the details", "Make Home yours" (arrange cards). Sample: transactions, budget, recurring (`tabTours.ts:48`).
3. **transactions** (`tabTours.ts:162`): "Your month, as a heatmap", "Pick a day", "That day's payments", "Open a payment", "The full picture", "Travel through months". Sample: transactions, recurring (`:170`).
4. **budgets** (`tabTours.ts:275`): "Your monthly budget", "Recurring, on autopilot", "Peek at one", "How it's set up", "A limit for each category", "See what's inside", "Every payment, newest first". Sample (`:283`).
5. **insights** (`tabTours.ts:401`): "The month in numbers" and others. Sample (`:409`).
6. **askAi** "Ask AI" (`constants/featureTours.ts:16`): "Meet Dime Agent", "Try a question" (sample answer, nothing sent, `:46`), "Answers with charts", "Or type your own". Ends "Ask AI tour done".
7. **addMenu** "The + menu" (`constants/featureTours.ts:94`): "One button to add", "Type it in", "Just say it", "Snap a receipt".

**Entry points:**
- Auto-start: first-run tour, once per user per device (`useAppTourAutoStart.ts`, section 6 above).
- Header "?" button: tour of the focused tab (`navigation/MainTabNavigator.tsx:74`, `onHelpPress`, `launchTour(tourIdForTab(...))`).
- Settings → Tours (`screens/settings/SettingsScreen.tsx:127`, `SettingsTours` route `MainStackNavigator.tsx:163`).
- Get started card "Take a tour".
- "Up next" from a finished tour (`TourCard.tsx`, `onStartNext`).

**Navigation:** `launchTour` (`features/appTour/utils/launchTour.ts:14-25`) suppresses the first-run auto-start, closes the FAB, navigates to the tour's own tab (Ask AI runs over the current tab), then starts the tour (`appTourStore.ts:220`). Pushed screens are popped on finish (`appTourStore.ts:182-184`).

**Tour UI:** `features/appTour/components/AppTourOverlay.tsx:835` (mounted at root, `App.tsx`). `TourCard.tsx`: primary "Next" (`:260`), "Skip tour" (`:316-324`), "Not now" on some steps (`:430-437`), back arrow. Dimmed-area tap nudges the card toward its buttons (`TourCard.tsx:196-203`; this is the only "nudge" in the app).

**Skip and finish:** either marks the tour seen (`appTourStore.ts:266-282`). A skipped tour counts as done in Settings → Tours.

**Settings → Tours** (`features/settings/components/SettingsToursEditor.tsx:41-98`, `screens/settings/useSettingsToursScreenModel.ts`):
- Intro: "Short, hands-on walkthroughs of each part of Dime. Replay any of them whenever you like."
- Progress: "N of 7 tours done", "Each one takes under a minute and never changes your data."
- Rows: each tour, duration and summary, trailing check when seen, and "Play" or "Replay".
- When all seen: Tour master badge (shines once, `getTourMasterShineSeen`).

**Sample data** (`features/tourPreview`):
- Only for an account with no transactions: the first time a tour asks, the account is latched as empty (`tourPreviewStore.ts:72-90`, `latchAccountEmpty`). Each screen also checks its own real data is empty (`utils/realDataEmpty.ts`).
- The sample set is built locally (`utils/buildSampleMonth.ts`, `buildSampleSet`). Nothing is written to the server or the query cache (`utils/previewable.ts:4-7`, "Pure: nothing is written anywhere").
- Sample numbers are marked by a "Sample data" pill with a shimmer (`features/appTour/components/TourSamplePill.tsx:31`).
- Preview ends when the tour ends or the account changes (`endTourPreview`).

**States:** empty (sample data fills empty screens during the tour), loading (empty-state waits are bounded, `AppTourOverlay.tsx:~260`, audit), error (if Home fails the first-run tour never starts, F-21).

**Key files:** `features/appTour/store/appTourStore.ts` (358 lines), `features/appTour/hooks/useAppTourAutoStart.ts`, `features/appTour/utils/tourSeen.ts`, `features/appTour/utils/launchTour.ts`, `features/appTour/constants/tourRegistry.ts`, `features/appTour/constants/tourTypes.ts`, `features/tourPreview/store/tourPreviewStore.ts`, `features/tourPreview/hooks/useTourSampleSet.ts`, `features/tourPreview/hooks/usePreviewable.ts`.

**Endpoints:** none for the tours themselves. Tours read the normal Home and list queries, which may be sample data during a tour.

**Observations:**
- Skip marks a tour seen; there is no way to see a tour again without the Settings → Tours row (fine, but skipping is permanent for auto-start).
- The first-run tour is tied to Home loading. If Home fails, nothing starts and nothing says so (F-21).
- Tours and the Get started card are linked: the card waits for the tour to be seen, and the tour's last step points at Home recent. The two overlap in teaching the same path.
- Seen state and "Replay" are per device.

---

## 5. Home tab (features/home, screens/home)

**Purpose:** a month at a glance, with what is due, where money went, and what to add next.

**Entry points:** the first tab; app launch; deep link to Home; the widget's header tap (`widgets/DimeWidget.tsx:259-266`, `deepLinkUrls.home`).

**Screen:** `screens/home/HomeScreen.tsx` (43 lines) with `useHomeScreenModel.ts` (314 lines). Header (bell, gear, "?") from `MainTabNavigator.tsx:64-88`. The header bell shows an unread dot when the unread count is above zero (`MainTabNavigator.tsx:125-136`).

**Layout order** (`features/home/components/HomeContent.tsx`):
1. Error line "Could not load spending data." (only when the overview query fails, `HomeContent.tsx:~128`).
2. **Broke Report banner** (`features/brokeReport/components/ReportBanner.tsx:21-63`). Not arrangeable. Title "Your {Month} Broke Report is ready" (accessibility label "...See how your wallet did."). Tap opens `BrokeReport` for that period (`screens/home/useHomeScreenModel.ts` via `brokeReportRoute.ts`). "×" dismisses (stored per user and month, `lib/reports/reportBannerStorage`). Shows only for the newest report, in the first seven days (IST) of the month after it (`features/brokeReport/hooks/useReportBanner.ts`, `utils/bannerRule.ts:12`).
3. Arrangeable cards in saved order (default order from `features/cardLayout/cardIds.ts:48-52`, card names from `features/cardLayout/cardMeta.ts:26-31`):
   - **This month** (`home.month`): hero card, plus sync status under it (Pending chip and "Updated …" text, only when there is something to say). Tap "Set a budget ›" when no budget (`HeroMonthCard.tsx:85-88`).
   - **Get started** (`home.getStarted`): section 3 above.
   - **Month stats** (`home.stats`): income (credited), spent, net. Not tappable (`MonthStatRow.tsx`).
   - **Upcoming** (`home.upcoming`): reminders and recurring items due soon. Hidden when empty (`HomeUpcomingSection.tsx:49-51`). Row tap: a recurring item opens Budgets → recurring with its kind (`useHomeScreenModel.ts:217-222`); a reminder opens `ReminderDetail` (`:224-228`). "See all" opens Budgets → recurring (`:230-232`, not a reminders list). "+" (Add a reminder) opens `ReminderEditor` (`:233-235`). Labels "See all upcoming", "Add a reminder" (`HomeUpcomingSection.tsx:61, 73`).
   - **Top categories** (`home.categories`): up to a few categories with spend. Row tap opens `TransactionsList` filtered by category, this month (`useHomeScreenModel.ts:258-270`). "View all" opens Budgets → categories (`:198-200`). Empty copy from `emptyStateCopy.homeCategories`.
   - **Recent transactions** (`home.recent`): latest rows. Row tap opens `TransactionDetail`; a pending (not yet synced) row opens the Pending sheet instead (`useHomeScreenModel.ts:237-249`). "View all" opens `Transactions` list for this month (`:205-211`). Empty state with "Add expense" and "Say it" (section 6 of walkthrough).
4. "Arrange" button at the bottom (`ArrangeCards`, section 8).

**States:**
- Loading: skeleton rows in Recent and Categories; hero shows loading (`isLoading = props.isPending`).
- Error: the line above; sections still render with what is cached.
- Empty: described per card above.
- Offline: the outbox chip shows what is waiting; data comes from the persisted query cache.

**Endpoints** (from the audit, verified against the hooks): `GET /api/v1/transactions/home`, `GET /api/v1/transactions/month-summary`, `GET /api/v1/budget`, `GET /api/v1/recurring/month`, `GET /api/v1/reminders`, `GET /api/v1/me/onboarding-progress`, `GET /api/v1/notifications/unread-count`, `GET /api/v1/reports`.

**Key files:** `screens/home/useHomeScreenModel.ts` (navigation handlers `:198-270`), `features/home/components/HomeContent.tsx` (card map), `features/home/components/HeroMonthCard.tsx`, `MonthStatRow.tsx`, `HomeUpcomingSection.tsx`, `HomeCategoriesSection.tsx`, `HomeRecentSection.tsx`, `features/brokeReport/components/ReportBanner.tsx`, `features/brokeReport/hooks/useReportBanner.ts`, `features/cardLayout/components/OrderedCards.tsx`.

**Observations:**
- No "nudge" component exists on Home. Searched "nudge", "Nudge", "tip": the only nudge is the tour card's animation (`TourCard.tsx:196`), and the Home tip cards are retired (`features/onboarding/__tests__/tipCardsRetired.test.ts`). The closest prompts are the "Set a budget ›" call to action, the Get started card and the Broke Report banner.
- The Upcoming card disappears completely when empty, so a new user has no "Add a reminder" on Home (`HomeUpcomingSection.tsx:49-51`).
- "See all" on Upcoming goes to Budgets, not a list of upcoming items (`useHomeScreenModel.ts:230-232`).
- Month stats are not tappable; the tour's stats step points at them.
- Two "Pending" labels exist: chip "Pending n" (`PendingChip.tsx:54`) and the sheet title "Waiting to sync (n)" (`PendingSheet.tsx:151`).

---

## 6. Notifications inbox (screens/notifications, features/notifications)

**Purpose:** a list of in-app notices (capture and budget alerts, reports, reminders), with read state.

**Entry points:** bell icon in the Home header (`MainTabNavigator.tsx:64-67`, `onNotificationsPress`, `stackNavigation.navigate("Notifications")`). Unread dot on the bell when the count is above zero (`MainTabNavigator.tsx:125-136`).

**Screen:** `screens/notifications/NotificationsScreen.tsx` (187 lines) with `useNotificationsScreenModel.ts` (110 lines).

**What appears:** rows grouped by date (`features/notifications/utils/groupNotificationsByDate.ts`). Each row has a kind icon, title and body, and time. Unread rows have stronger text (`NotificationBentoRow.tsx:52-60`). Infinite paging (`loadMore`).

**Filter tabs** (`features/notifications/components/NotificationsFilterTabs.tsx:19-23`): "All", "Unread", "Read".

**States:**
- Loading: skeleton rows (`NotificationsInboxSkeleton`).
- Error: error state with retry (`useNotificationsScreenModel.ts:22-30`).
- Empty, no notifications at all: "No notifications yet" / "Capture and budget alerts will show up here." (`screens/notifications/notificationEmptyCopy.ts`).
- Empty, per filter: All "No notifications / You're all caught up."; Unread "No unread / You're all caught up."; Read "No read items / Open a notification to see it here."
- Offline: the list reads the MMKV cache (`features/notifications/cache/notificationListCache.ts`, `syncNotificationsMmkv.ts`).

**Tap targets and actions** (`screens/notifications/useNotificationsScreenModel.ts:33-81`):
- Tapping a row marks it read first (`markRead`, `:35`), then navigates by its action:
  - `home`: goes back (`navigation.goBack()`, `:40-41`), not to Home explicitly.
  - `manual_add`: opens `ManualAddTransaction`.
  - `transaction_detail`: if the transaction is in the cache, opens `TransactionDetail`; otherwise toast "Open Transactions to view this entry" and opens the Transactions tab (`:43-57`).
  - `report`: opens `BrokeReport` for the period.
  - `reminder`: `ReminderDetail` if there is a reminder id, otherwise `Reminders`.
  - `none`: no navigation; still marked read.
- Swipe left on a row (`NotificationBentoRow.tsx:114-160`, `ReanimatedSwipeable`): "Mark as read" (unread rows only, accessibility label "Mark as read") and "Delete" (label "Delete notification"). Delete has no confirm (acceptable for an inbox, per audit).

**Read state:** unread until tapped or "Mark as read". The filter and the bell's dot follow the server count.

**Endpoints:** `GET /api/v1/notifications` (list, paged), `PATCH /api/v1/notifications/:id/read`, `DELETE /api/v1/notifications/:id`, `GET /api/v1/notifications/unread-count` (`features/notifications/api/notificationsApi.ts:79-110`; server `api/src/features/notifications/routes.ts:16-26`). Live updates via `useNotificationsRealtimeSync` (`features/notifications/hooks/useNotificationsRealtimeSync.ts`).

**Key files:** `features/notifications/hooks/useNotificationsFeed.ts:43-180` (infinite query, optimistic mark-read and delete with rollback), `features/notifications/utils/normalizeNotification.ts`, `features/notifications/utils/findTransactionInCache.ts`, `features/notifications/components/NotificationBentoRow.tsx`.

**Observations:**
- Tapping a row with action `none` still marks it read. Fine, but worth knowing.
- The `home` action uses `goBack()`. If the notification was opened without a back stack, this may do nothing (Not verified).
- A transaction not in the cache is not fetched; the user is sent to the list with a toast.
- Icon-only swipe actions are not reachable without a swipe gesture on screen readers unless the swipe actions are announced. The row sets `accessibilityActions` ("markAsRead", "delete") at `NotificationBentoRow.tsx:153-155`, so custom actions exist; the visible label is "Mark as read" / "Delete".

---

## 7. Home-screen widget (frontend/src/widgets, features/widgetActions)

**Purpose:** show this month's spend on the home screen and add an expense from there, without opening the app.

**Platform:** Android only (`app.json` plugins, `widgetprovider_dime.xml`, `index.js:6-17`). Refresh every 30 min (`app.json:110`, `updatePeriodMillis: 1800000`).

**Entry points:** add from the launcher (widget picker, see the how-to in section 3).

**What it shows** (`widgets/dimeWidgetModel.ts`, `widgets/DimeWidget.tsx`):
- Month column: title, amount spent this month, budget bar and line, fixed and flexible split. Layout is "full" or "compact" by height (`dimeWidgetLayout`). Categories column appears when the widget is wide enough (`dimeWidgetShowsCategories`).
- Amounts can be masked as "₹ ••••" by the setting "Hide amounts on widget" (`features/settings/components/SettingsAppearanceEditor.tsx:55-58`, `widgetFormat.ts:maskAmount`).
- Signed-out state: title "Dime", text "Sign in to Dime", accessibility "Dime. Sign in to Dime. Opens the app." (`dimeWidgetModel.ts:~8-18`). Button text "Open Dime" in the card (below).
- Data source: the snapshot written by `lib/widgets/widgetSnapshotWriter.ts` after successful cache updates (trailing wait, `:17`), read from MMKV.

**Buttons** (`widgets/DimeWidget.tsx:37-43`):
- "Add" (primary, `dimecard://add`), "Scan" (`dimecard://scan`), "Gallery" (`dimecard://gallery`), "Voice" (`dimecard://voice`), each with the card token. "Ask AI" opens the app's agent (`deepLinkUrls.agent`).
- Tapping the header or body opens Home (`DimeWidget.tsx:259-266`).

**Quick add flow:**
1. Tap "Add". The launcher opens `WidgetActionsActivity`, a second Android Activity with its own JS component "WidgetActions" (`index.js:9-15`, `plugins/withWidgetActions.js:5-7`). It draws over the app.
2. `useCardLaunch` reads the `dimecard://` URL (`features/widgetActions/hooks/useCardLaunch.ts:20-51`). `parseCardUrl` (`utils/parseCardUrl.ts:13-27`) checks the token. Without a valid token from our own widget the card asks first.
3. `WidgetActionsRoot.tsx:21-42` picks the card by mode. No session → `SignedOutCard` "Sign in to Dime" / "Open Dime and sign in to add expenses from your home screen." with "Open Dime" (`SignedOutCard.tsx:25-27`).
4. **QuickAddCard** (`components/QuickAddCard.tsx`): amount field (required), category chips from spend categories (required), "Paid to (optional)" payee field, and "Save" disabled until amount and category are set (`:60`). Save calls `addExpense` (`utils/addExpense.ts`), which uses `submitManualTransaction` with a per-card idempotency key (`:55`). Success shows "Added ₹X · payee" and the card closes. Error text below the form, with a fallback "Couldn't save. Try again.".
5. **Voice:** "Tap to start recording" → "Stop" → processing, with "Cancel" (`VoiceCard.tsx:24-63`).
6. **Scan and Gallery:** confirm "Scan a receipt?" or "Pick a receipt?" with "Continue" and "Cancel" (`PickedCaptureCard.tsx:13-16, 37-39`), then the receipt pipeline. Busy and error states in `CapturePill.tsx` ("Try again", "Enter amount", "Close").

**States:** signed-out card; loading (inside the card); error (inline alert text); success ("Added ..."); pill for capture status.

**Endpoints:** `POST /api/v1/transactions` (via `submitManualTransaction`), voice and receipt uploads, `GET /api/v1/ingest/jobs/:id` (`features/widgetActions/api/ingestJobApi.ts:40`). Widget data comes from the cached queries, no widget endpoint.

**Key files:** `frontend/src/widgets/DimeWidget.tsx`, `widgets/dimeWidgetModel.ts`, `widgets/renderWidget.tsx`, `widgets/widgetTaskHandler.tsx`, `widgets/refreshWidgets.ts`, `frontend/index.js`, `frontend/plugins/withWidgetActions.js`, `features/widgetActions/components/WidgetActionsRoot.tsx`, `QuickAddCard.tsx`, `VoiceCard.tsx`, `PickedCaptureCard.tsx`, `SignedOutCard.tsx`, `features/widgetActions/utils/addExpense.ts`, `lib/deepLinks/deepLinkUrls.ts:42-47`, `lib/widgets/widgetSnapshotWriter.ts`.

**Observations:**
- Quick add needs a category; the app's own add form does not (audit: manual add category is optional for expenses). The widget is stricter than the app.
- The widget card shows "Added ..." for a short linger (`QuickAddCard.tsx:78-83`) and then closes; there is no Undo in the card, while the app offers Undo on delete. How the widget reports offline saves is not verified (the card calls `submitManualTransaction`, which the app uses for offline queueing).
- The widget card is a separate Activity, so it does not go through the root navigator or the first-run gates. If the user has no session, the signed-out card is the only path.
- Gallery and camera permissions are not traced in the card (Not verified).

---

## 8. Cross-cutting UX

### Offline outbox (`features/outbox`, `lib/outbox`)
- **What is queued:** manual adds, voice notes, receipt photos, edits and deletes of unsynced rows (`lib/outbox/outboxQueue.ts`; `useDeleteTransactionMutation.ts:6`).
- **Where the user sees it:**
  - Chip "Pending n" on Home (`features/outbox/components/PendingChip.tsx:19-54`). Shown only when something is waiting.
  - Sheet "Waiting to sync (n)" (`PendingSheet.tsx:101-169`, rendered once at the root in `App.tsx`). Per item: summary, status line, "Retry" (failed or blocked items), "Discard" (with confirm), and "Sync now" when online (`PendingSheet.tsx:78-93, 132-143`).
- **Status copy** (`features/outbox/utils/pendingStatus.ts:47-69`):
  - "Sending…"
  - "Waiting for connection" (offline)
  - "Retrying in 30 s" (countdown while the sheet is open)
  - "Waiting to send"
  - "Daily limit reached. Retries tomorrow" (blocked by the daily limit, `lib/outbox/outboxPolicy.ts:~100`)
  - "Couldn't sync: …" (failed)
  - "Too old to sync" (older than 30 days, `outboxPolicy.ts:19, 26`)
  - "Sign in again to sync" (`lib/outbox/failure.ts:44`)
- **Retry timing:** back-off 5 s, 15 s, 30 s, 60 s, 2 min, 5 min (`outboxPolicy.ts:11`).
- **When it drains:** on sign-in, on connectivity restore (NetInfo), and on app foreground (`lib/outbox/outboxSync.ts:406-427, 440-466`).
- **Toast wording:** "Saved. It will be read when you're back online." for voice and receipt (`useVoiceCaptureSession.ts:283`, `useReceiptCameraTransaction.ts:117`). "Saved offline. It will sync when you're back online." for edits (`useEditTransactionScreenModel.ts:284`).
- **Sign-out:** the confirm names unsynced entries (step "Returning user"). Expiry wipes them silently (F-04).

### Realtime updates (`lib/realtime`)
- One WebSocket to `/api/v1/realtime` (`lib/realtime/realtimeClient.ts:2-6, 71-76`), shared by hooks for transactions, categories and notifications (mounted in `navigation/RootNavigator.tsx:50-60`).
- Reconnect with back-off, reconnect on token refresh (`realtimeClient.ts:126-138`). On resync the transaction-derived queries are invalidated (`features/transactions/hooks/useTransactionsRealtimeSync.ts:35, 69`).
- Users see updates as list and total changes, and the notification bell dot. There is no "live" indicator. Not verified on device.

### Toasts (`features/toast`, `components/toast/ToastHost.tsx`, `stores/toastUiStore.ts`)
- Variants: success, error, warning, info (`features/toast/types.ts`).
- Position: bottom (default) or top (`ToastHost.tsx:127-130`, safe-area aware).
- Duration: 5 s default and 5 s with an action (`stores/toastUiStore.ts:5-6, 20-22`).
- Optional action button, used for Retry and Undo (delete undo, `useDeleteTransactionMutation.ts`).
- Used for save confirmations, offline saves, "Open Transactions to view this entry", and errors.

### Haptics (`lib/haptics`)
- `triggerHaptic` (light tap) and `triggerConfirmHaptic` (confirm) and tick (`lib/haptics/nativeHaptics.ts:12-22`). All return early when haptic feedback is off (`hapticPreferencesStorage`).
- Celebration effects (confetti and burst) have their own switch (`getCelebrationsEnabled`, `stores/celebrationStore.ts`).
- Used on FAB and header taps (`MainTabNavigator.tsx:64-80`, `DimeTabBarFabActions.tsx:143`).

### Theme and appearance (`theme`, Settings → Appearance)
- Choices: "System default", "Light", "Dark" (`theme/themePreference.ts:9-26`). Stored under `preferences.theme_mode`. Native night mode is set too (`modules/dime-system`, `themePreference.ts:4`).
- Also in Appearance: "Hide amounts on widget" (`SettingsAppearanceEditor.tsx:55-58`).
- Screen: `screens/settings/SettingsAppearanceScreen.tsx`; editor `features/settings/components/SettingsAppearanceEditor.tsx:39-46`.

### Card layout (`features/cardLayout`)
- Arrangeable screens: Home, Budgets, Insights. Transactions is not (`features/cardLayout/cardIds.ts:6-10`).
- Entry: "Arrange" button at the bottom of the screen (`features/cardLayout/components/ArrangeCards.tsx:19-60`).
- Sheet (`ArrangeSheet.tsx:53-62`): header with Cancel, "Arrange <screen>", Done; drag list of card names; "Reset to default". Cancel, backdrop tap, Android back or drag-down saves nothing. Done applies and saves.
- Save: `PATCH` user settings with `cardLayouts` (`features/settings/sync/cardLayoutSync.ts:48-70`). If offline the order is kept and synced later (`startCardLayoutSync`, `App.tsx`).
- Hidden cards free their slot (`useCardSlotEmpty`, `CardSlot`). The Get started slot collapses when the card is hidden.

### Session and sign-out feedback
- Covered in "Returning user" and section 2.

---

## 9. Observations, consolidated (neutral, not confirmed bugs)

1. **Route fallback for a new account** (`resolveRootAppRoute.ts:29-33`): `/me` failing with no cache sends a new user to Home without a username. Deliberate per the comment; the first-run experience can differ offline.
2. **Avatar upload gates every finish** (`useProfileSetupScreenModel.ts:76`): Skip and Continue both run it (F-10).
3. **Server errors on the goal step only** (`ProfileSetupScreen.tsx:17`) (F-11).
4. **Goal choice is device-only** (`goalStorage`), and the copy says "You can change anything later"; no in-app place to change the goal was found.
5. **Device-only onboarding state** (`dime-onboarding` MMKV: tour seen, checklist hidden, goal, permission asked). A returning user on a new device sees the first-run tour and the checklist again.
6. **Get started waits for the tour** (`useGetStartedChecklist.ts:~62`), and skipping a tour counts as seen. A user who never finishes the tour sees the card only after skipping or finishing.
7. **Upcoming disappears when empty** (`HomeUpcomingSection.tsx:49-51`), removing "Add a reminder" from Home for new users.
8. **"See all upcoming" goes to Budgets, not a reminders list** (`useHomeScreenModel.ts:230-232`).
9. **Two Pending labels** ("Pending n" vs "Waiting to sync (n)").
10. **Notification `home` action uses goBack** (`useNotificationsScreenModel.ts:40-41`) (Not verified).
11. **Widget quick add requires a category**, unlike the app's manual add (`QuickAddCard.tsx:60`).
12. **Permission denial has no Settings path** for camera and microphone (F-08).
13. **Sign-out wording vs expiry:** sign-out warns about unsynced entries; expiry wipes them with no message (F-04).
14. **No nudge component on Home** (the search found only the tour card nudge and retired tip cards).

---

## 10. Unknowns and not verified

- Expo-updates behaviour for `checkAutomatically: "ON_LOAD"` with a 5 s fallback. Context7 is not callable in this session; config names only.
- Android reinstall: whether SecureStore and MMKV are removed (expected, not run).
- Real device behaviour: Google account chooser, TalkBack, largest font, both themes, small screens. Audit lists these as not done.
- Server-side validation of usernames beyond length (`api/src/features/user-profile/schemas.ts:13`). Only the client regex was read.
- Whether the widget reports offline saves the same way the app does.
- Whether photo (gallery) permission is requested and how it is denied.
- Whether "Set a budget" from the hero and the Budgets empty state use the same EditMonthlyBudget path (read, not run).
- What "Updated …" text on Home shows and when (`useHomeScreenModel.ts`, `updatedLabel`, not traced).
- Broke Report banner "unviewed" check (`features/brokeReport/utils/bannerRule.ts`) read only for its signature.
