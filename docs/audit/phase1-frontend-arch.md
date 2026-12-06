# Dime mobile app: architecture and platform audit (discovery)

Scope: `C:\Dime\frontend` (Expo SDK 54, RN 0.81.5, React 19.1, TanStack Query 5.101, Zustand 5). Read-only. No repo file was edited. Date of audit: 2026-12-05.
Paths below are relative to `C:\Dime\frontend\` unless absolute.

NativeWind is NOT used: no `nativewind`/`tailwind` in package.json, no `className=` in `src`. Styling goes through `createThemedStyles` (`src/theme`, e.g. `src/App.tsx:263`).

---

## Architecture

**Boot and shell**
- `index.js:1-17`: imports reanimated, `./splashGate` (keeps the native splash up, `splashGate.js:12`), registers `App` (`src/App.tsx`, re-exported at `App.tsx:1`), a second root `WidgetActions` (`index.js:15`) and the headless widget task (`index.js:17`).
- `src/App.tsx:54-57`: `GoogleSignin.configure` from `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, at module import.
- `src/App.tsx:169-212`: one `QueryClient` (`createAppQueryClient`, `src/lib/appBootstrap.ts:77-108`); effects start the outbox (`:182`), card-layout sync (`:185`), widget snapshot writer (`:188`), and `persistQueryClientSubscribe` (`:208`). Each effect returns an unsubscribe.
- `src/App.tsx:235-251`: provider stack (QueryClientProvider > GestureHandlerRootView > SafeAreaProvider > `AppErrorBoundary` > splash > keyboard > `AppRoot`).
- `src/navigation/RootNavigator.tsx:48-77`: signed-in state from `useAuthSessionStore`; route chosen by `resolveRootAppRoute`. Sign-in screen is `RootNavigator.tsx:97`.

**State**
- Zustand stores in `src/stores/` (14 files). `authSessionStore.ts:13-22` seeds from the persisted session synchronously and mirrors `subscribeSession`. `userId` changes only on a user change, which drives wipes.
- Outbox store (`src/stores/outboxStore.ts:33-92`): in-memory mirror, every change written through to MMKV (`commit`, `:35-41`). Never in React Query (`:31`).
- Server state: React Query. Defaults in `src/lib/appBootstrap.ts:95-101`: `staleTime` 24 h, `gcTime` 7 d, `retry: 1`. Mutations get no retry (library default).

**Auth and tokens**
- Session store: MMKV `dime-auth-encrypted`, AES-256, key kept in SecureStore (`src/lib/auth/authStorage.ts:9, 26-34, 43-49, 98-125`). Read synchronously at import (`:139-150`) and at `session.ts:29`.
- `src/lib/auth/session.ts`: in-memory `current` (`:29`). `commit()` persists first, then notifies listeners (`:59-69`). `refreshSession` is single-flight (`:184-205`), with a stale-token shortcut (`:194-199`). `runRefresh` (`:147-171`): 200 rotates, 401 clears, 5xx/429/timeout keeps the session (throws `AuthNetworkError`). `getAccessToken` refreshes within 60 s of expiry (`:212-231`).
- Google sign-in: `src/features/auth/hooks/useGoogleSignIn.ts:35-47` gets an ID token, then `signInWithGoogleIdToken` (`session.ts:129-145`) POSTs `/api/v1/auth/google`.

**API client**
- `src/lib/api/dimeApi.ts`: axios, `timeout: 45_000` (`:68`), base URL from `baseUrl.ts:44-51` (origin only, `EXPO_PUBLIC_API_BASE_URL`; emulator rewrite for dev only, `:14-42`).
- Request interceptor (`:127-153`): outbox user guard (`assertOutboxUser`, `:155-159`), bearer header, multipart fix, ETag header.
- Response interceptor (`:248-295`): ETag cache (304 becomes cached 200, `:207-242`); on 401, one forced refresh and retry (`:272-293`, `_authRetried` guard).
- `forceRefreshAccessToken` (`:116-125`) swallows every refresh error and returns null, so an offline refresh looks like a rejected one (see A-10).

**Offline outbox**
- `src/lib/outbox/sendOrQueue.ts:13-31`: offline or "retry"-class failure means queue with the same idempotency key. Other errors rethrow.
- Drain (`src/lib/outbox/outboxSync.ts:107-131`): FIFO, single-flight, `again` flag (`:108-110, 259-279`). Per-item `attempt` (`:134-255`): edits/deletes (`:165-176`), manual (`:177-185`), voice/receipt file (`:186-205`). Catch (`:206-255`): 404 means done (delete) or gone (edit); 409 stale drops the edit; offline defers the others.
- Triggers (`:444-496`): sign-in, connectivity regained, AppState active, a retry timer (`:406-437`), and one NetInfo fetch at start.
- Persistence: `src/lib/outbox/outboxStorage.ts:10` (MMKV `dime-outbox`, not encrypted), `:55-71` (items left "sending" by a kill return to "queued"). Captured voice/receipt copies live in `documentDirectory/outbox/` (`outboxFiles.ts:12-36`).
- Idempotency: `submitTransactionApi.ts:154, 257, 310` sends `Idempotency-Key` on create, voice, receipt.

**Realtime**
- `src/lib/realtime/index.ts:31-56`: one `RealtimeClient` with token from `getAccessToken`, socket created with `Authorization: Bearer` (`:37-40`), so the token is not in the URL. `onAppActive` only handles `active` (`:47-54`).
- `src/lib/realtime/realtimeClient.ts`: URL from base (`:71-77`, http to ws). Ping 25 s (`:63`), pong timeout 10 s (`:65`), backoff 1 s to 30 s with jitter (`:66-67, 359-371`). Close 4001 reconnects at once (`:267-270`). Forced token refresh once per streak (`:276-280`).

**Wipe and cache scoping**
- `src/lib/userTransitionWipe.ts:15-19`: wipe when `userId` changes from a known user (sign-out, switch, revoke).
- `src/lib/userDataWipe.ts:78-87`: bump epoch and abort tracked requests (`src/lib/userDataEpoch.ts:14-20`), cancel and clear the query cache, clear all user MMKV, reset user-scoped UI stores, clear ETags.
- `src/lib/appBootstrap.ts:53-60`: at launch with no session, all API data on disk is cleared. This covers an interrupted sign-out.
- Query keys carry the user id (`src/lib/queryCachePolicy.ts:28-31`); `keepPreviousDataForUser.ts:12` refuses cross-user placeholders.
- Persistence policy (`src/lib/queryCachePolicy.ts:60-105`): reminders, payees, limits, onboarding, notifications, detail and history queries not persisted; signed media URLs stripped (`:17-19, 118-149`). Cache buster = app version + OTA update id + schema (`src/lib/cacheVersion.ts:29-33`); 7-day max age (`src/lib/queryPersister.ts:23`).

**Notifications and deep links**
- `src/lib/notifications/expoNotificationsSetup.ts:5-21`: handler and channel `dime-alerts` (MAX importance). Push token sync `src/features/settings/utils/syncExpoPushToken.ts` (registered only when `deviceNotificationsEnabled`, `src/lib/appBootstrap.ts:235-246`, check-only, no prompt).
- Tap handling: `src/lib/notifications/useNotificationOpenHandler.ts:192`, routing via `resolvePushAction.ts:24-50` (typed, falls back to inbox).
- Deep links: `src/lib/deepLinks/useDeepLinkHandler.ts:30-59` (initial URL and `url` events, queued in `pendingDeepLinkStore`). `parseDeepLink.ts:53-94` is a strict whitelist; `add` only prefills (`:68-78`), and `runDeepLinkIntent.ts` has no submit path.

**Error reporting**
- `src/lib/reportError.ts:9-13`: `console.error` in `__DEV__` only, release silent. It is the single hook (the comment at `:6-7` expects Sentry later). Called by `AppErrorBoundary.tsx:39-40`, the query and mutation caches (`appBootstrap.ts:80-94`), and outbox failures (`outboxSync.ts:249, 272`).

**OTA updates**
- `app.json:125-141` (URL, `ON_LOAD`, 5 s fallback, `codeSigningCertificate: ./certs/certificate.pem`, `runtimeVersion: appVersion`). `app.config.js:53-54` allows an env override.
- Server: `api/src/features/updates/routes.ts:88-105` returns the precomputed signature when the client sends `expo-expect-signature`, and 503 when it is missing. The private key stays outside the repo (`scripts/publish-update.mjs:45`, `DIME_UPDATES_PRIVATE_KEY`, verified against the cert at `:105-106`).

---

## Platform config

| Item | Value | Where |
|---|---|---|
| Expo / RN / React | SDK 54, RN 0.81.5, React 19.1.0 | `package.json:35, 60, 59` |
| New Architecture | enabled (JS + Gradle) | `app.json:11`, `android/gradle.properties:38` (generated) |
| Hermes | enabled | `android/gradle.properties:42` (generated) |
| React Compiler | on | `app.json:116-118` |
| R8 / shrink (release) | on | `app.json:57-60`, `android/gradle.properties:67-68` (generated) |
| debuggable | not set (default false) | `android/app/build.gradle` (generated) |
| Dev menu / dev client | not installed | `package.json` has no `expo-dev-client` or `expo-dev-menu` |
| Min SDK (effective) | 24 (Expo default) | `expo-modules-core/.../ProjectConfiguration.kt:55-56`; `app.json:24` says 26 but nothing reads it (see A-11) |
| Target / compile SDK | 36 (Expo default) | `ProjectConfiguration.kt:57-58` (also `targetSdkVersion 36.0` in the aar manifests) |
| versionName / versionCode | 1.7.0 / 8 | `app.json:5, 22`, `package.json:4`, `android/app/build.gradle:103-104` (generated) |
| allowBackup | false (manifest, app.json, app.config.js) | `android/app/src/main/AndroidManifest.xml:17`, `app.json:23`, `app.config.js:63` |
| Cleartext (release) | ALLOWED in the generated manifest | `AndroidManifest.xml:17`, see A-01 |
| Signing (release) | upload key via env, else debug key | `android/app/build.gradle:116-131`, `plugins/withReleaseSigning.js:25-48` |
| Strict TS | yes | `tsconfig.json:4`; no `as any` or `@ts-ignore` in non-test `src` (the 5 grep hits were comments) |
| Lint / tests | `expo lint`, Jest (`jest-expo`) | `package.json:13-14, 84-93` |
| Crash / analytics SDK | none | `package.json` (no Sentry, Crashlytics, Firebase, analytics) |
| Google services file | committed | `google-services.json` (tracked; Firebase project config, not a secret) |
| Signing cert | public cert committed; private key outside repo | `certs/certificate.pem` (tracked); root `.gitignore:85` |
| `android/` folder | gitignored and generated by prebuild | root `.gitignore:58` |
| Permissions (app-declared) | POST_NOTIFICATIONS, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, VIBRATE, INTERNET, READ/WRITE_EXTERNAL_STORAGE, SYSTEM_ALERT_WINDOW (+ CAMERA merged) | `AndroidManifest.xml:2-9`; `app.config.js:37-40` |
| Exported components | MainActivity, WidgetActionsActivity (`dimecard://`) | `AndroidManifest.xml:27, 45-50` |
| Exact alarms | not used (DAILY trigger, no SCHEDULE_EXACT_ALARM) | `src/lib/notifications/dailyExpenseReminderSchedule.ts:17-21` |

---

## Findings

Status: CONFIRMED = seen in source or generated config. SUSPECTED = inferred, needs a run or a server check.

| ID | Priority | Status | file:line | Why | Fix |
|---|---|---|---|---|---|
| A-01 | High | CONFIRMED | `android/app/src/main/AndroidManifest.xml:17`; `app.config.js:28-31`; `scripts/build-apk.mjs:30, 47` | The local release path runs `expo prebuild` with no `APP_VARIANT` and no `EAS_BUILD_PROFILE`, so `allowsCleartextTraffic()` returns true and the release manifest sets `usesCleartextTraffic="true"`. The `app.config.js:4-12` policy says preview and production must be HTTPS-only. | Set `APP_VARIANT=production` in `build-apk.mjs` before prebuild, and fail the build if the generated manifest still has cleartext. Check the built APK's merged manifest too. |
| A-02 | High | CONFIRMED | `src/lib/reportError.ts:9-13`; `.env` (`EXPO_PUBLIC_SENTRY_DSN`, no reader in `src`); no `ErrorUtils` or `setJSExceptionHandler` in `src` | Release errors are silent. JS exceptions outside React and native crashes are invisible. The DSN is provisioned but unused, and no SDK is installed. | Add a crash SDK (e.g. `@sentry/react-native`), init in `index.js` before `App`, forward from `reportError`, add a global JS error handler, scrub PII. |
| A-03 | Medium | CONFIRMED | `src/lib/queryPersister.ts:16`; `src/lib/outbox/outboxStorage.ts:10`; `src/lib/notifications/notificationsMmkv.ts:8`; `src/lib/profile/profileMmkv.ts:5`; `src/lib/widgets/widgetSnapshotMmkv.ts:10`; `src/lib/widgets/widgetCaptureMmkv.ts:9`; `src/lib/settings/userSettingsMmkv.ts:10` | Only the auth store is encrypted (`authStorage.ts:43-49`). Transactions, budgets, pending writes (payee, amount, note) and widget balances sit in plaintext MMKV in app-private storage. `allowBackup=false` blocks backup, not a rooted device or a file-access exploit. | Reuse the SecureStore-held key for `rq-cache`, `dime-outbox` and the rest (`encryptionKey`). Clear the old plaintext stores once on upgrade. |
| A-04 | Medium | CONFIRMED (declared); origin partly SUSPECTED | `android/app/src/main/AndroidManifest.xml:5, 7, 9`. READ and WRITE_EXTERNAL_STORAGE from `node_modules/expo-file-system`, `expo-image-picker`, `expo-image` manifests. SYSTEM_ALERT_WINDOW: no source found in `node_modules` or `plugins/` | Broad storage and overlay permissions are declared but not needed on Android 13+ (Photo Picker, SAF). WRITE_EXTERNAL_STORAGE is ignored from API 29. Play policy restricts both areas. | Strip with `tools:node="remove"` in a config plugin. Confirm SYSTEM_ALERT_WINDOW is unused and remove it. |
| A-05 | Medium | CONFIRMED | `android/app/build.gradle:131`; `plugins/withReleaseSigning.js:25-48`; `scripts/build-apk.mjs:26-28` | When the upload keystore is missing, the release build type silently uses the debug key. The build script only warns. A debug-signed APK can be shipped by mistake and cannot upgrade a real install. | Throw a `GradleException` in the release signing config when `DIME_UPLOAD_STORE_FILE` is missing. Make `build-apk.mjs` exit non-zero. |
| A-06 | Medium | SUSPECTED | `src/lib/auth/session.ts:12, 80-110, 147-171` (comment at `:150`) | A refresh the server rotated but the client timed out on (20 s) leaves the old refresh token in storage. The next refresh replays it, the server revokes the family (per the comment), and the 401 path clears the session (`:163-167`). Forced sign-out on flaky networks. | Check the API rotation and grace-period rules in `api/`. If there is no grace window, retry the same token once after a timeout, or keep the previous token briefly. |
| A-07 | Medium | CONFIRMED | `src/lib/api/baseUrl.ts:44-51`; `src/lib/realtime/realtimeClient.ts:71-77`; `src/lib/auth/session.ts:89` | Nothing enforces `https` for the base URL in release. Combined with A-01, an `http://` base URL would send bearer and refresh tokens in clear, over both HTTP and `ws://`. | In release (`!__DEV__`), throw at startup if the base URL is not `https://`. Keep `ws://` only for dev. |
| A-08 | Low | SUSPECTED | `src/lib/realtime/index.ts:47-54`; `src/lib/realtime/realtimeClient.ts:63, 131-140` | No background handling. The socket and the 25 s ping keep running until the OS kills them. Battery and data cost. | On background, close the socket (code 1000). `reconnectNow` already handles reopen on active. |
| A-09 | Low | SUSPECTED | `src/lib/realtime/realtimeClient.ts:267-270` | Close code 4001 reconnects at once with `attempt = 0`, no backoff. If the server keeps answering 4001 after a refresh, this loops. | Count 4001 streaks toward backoff, or cap the immediate retries. |
| A-10 | Low | CONFIRMED | `src/lib/api/dimeApi.ts:116-125, 287-290` (vs. doc at `:51-56`) | `forceRefreshAccessToken` swallows `AuthNetworkError`, so an offline refresh on a 401 rejects with the original 401, same as a revoked session. The doc says offline should differ. The session is kept, but a caller that treats 401 as "signed out" will misreport. | Let `AuthNetworkError` propagate from the interceptor, or map it to a distinct error the UI can show as "offline". |
| A-11 | Low | CONFIRMED | `app.json:24` (`minSdkVersion: 26`); `expo-modules-core/.../ProjectConfiguration.kt:55-56` (default 24) | The 26 is not wired into Gradle (no `minSdkVersion` in the `expo-build-properties` plugin config, `app.json:50-62`). Effective min SDK is 24, which is not what the config says. | Set `android.minSdkVersion` in `expo-build-properties` if 26 is intended, or drop the stale key. |
| A-12 | Low | CONFIRMED | `app.json:22`; `package.json:4`; `android/app/build.gradle:103-104` (generated) | Local APK builds hardcode versionCode 8 and versionName 1.7.0. The EAS `autoIncrement` (`eas.json:22`) only runs on EAS. A rebuilt APK with the same versionCode will not install over an existing one. `CLAUDE.md` says the live APK is 1.5.0, so the installed version is unclear. | Bump `app.json` versionCode per native release, and check the installed version before shipping. |
| A-13 | Low | CONFIRMED | `src/features/settings/utils/syncExpoPushToken.ts:18` | `console.warn` is not behind `__DEV__`, so it runs in release. All other `console` calls in `src` are guarded. | Guard it or route through `reportError`. |
| A-14 | Low | CONFIRMED | `src/features/onboarding/components/reel/ReelParts.tsx:33` | `allowFontScaling={false}` on the onboarding reel text. Users with large text settings get no scaling there. | Remove it, or cap with `maxFontSizeMultiplier`. |
| A-15 | Low | CONFIRMED | `app.json:131`; `android/app/src/main/AndroidManifest.xml:25` (generated) | All builds use the `production` OTA channel, including the sideloaded preview APK. A preview build receives production updates. | Use a separate channel for preview APKs if they should not receive production updates. |
| A-16 | Low | CONFIRMED | `android/app/src/main/AndroidManifest.xml:36, 40, 49`; `app.json:36` (autoVerify false) | Custom schemes `dime://` (unverified) and `dimecard://`. Any app can register them. Mitigated: the parser is strict and prefill-only (`parseDeepLink.ts:53-94`, no submit path in `runDeepLinkIntent.ts`), and the card needs a per-install token (`src/lib/widgets/widgetCardToken.ts:4-10`). | Accept, and keep the no-auto-submit rule. |
| A-17 | Low | CONFIRMED | `src/lib/auth/authStorage.ts:19-24` (comment at `:19`) | The comment says "32-byte AES-256 key", but the key is 16 random bytes as 32 hex characters (128-bit entropy). Not exploitable as written, but the claim is wrong. | Generate 32 random bytes, or fix the comment. |
| A-18 | Low | SUSPECTED | `package.json:28-29, 50, 56, 66, 69, 72`; `android/gradle.properties:31` (generated) | Heavy deps for low-end devices: Skia, Lottie, Victory, Reanimated, expo-image, plus both `react-native-share` and `expo-sharing`. Local builds ship arm64 only (`build-apk.mjs:47`), but EAS builds ship four ABIs. Not measured. | Measure APK size and cold start on a low-end device. Drop one of the two share libraries. |
| A-19 | Low | CONFIRMED | `plugins/__tests__.tmp` (tracked file); `.expo-test-bundle/`, `.expo-tmp-bundle-test/` (working tree) | Leftover test artifacts. Hygiene only. | Delete and gitignore. |

---

## Patterns and mitigations (checked, sound)

- **Token storage:** AES-256 MMKV, key in SecureStore, `allowBackup=false` with backup rules (`authStorage.ts:98-125`, `AndroidManifest.xml:17`). Auth MMKV is the only encrypted store.
- **Refresh:** single-flight (`session.ts:187-189`), stale-token shortcut (`:194-199`), persist before expose (`:58-69`). A superseded refresh returns the current session without committing (`:156-159`); that is intended, not a loss.
- **Outbox replay:** idempotency keys on create (`submitTransactionApi.ts:154, 257, 310`); edits carry `expected_updated_at` (`transactionsApi.ts:114-118`); a lost edit response is recognised by `patchAlreadyApplied` (`outboxSync.ts:381-388`); a delete that already landed is a 404 and counts as done (`:213-217`); `sending` is reset on load (`outboxStorage.ts:67`).
- **Cross-user cache:** user-scoped keys, epoch guard, wipe on switch, launch-time clear with no session (`appBootstrap.ts:53-60`), cache buster, and no persisted reminders or payees (`queryCachePolicy.ts:89-92`).
- **Lifecycle cleanup:** every `AppState`, `Linking`, `BackHandler`, `AccessibilityInfo` and NetInfo listener spot-checked returns a remove or unsubscribe. Timers spot-checked clear on unmount (`TourTitle.tsx`, `PendingSheet.tsx:121`, `useVoiceCardCapture.ts:160`).
- **Runtime permissions:** asked in context, not at launch (`src/features/onboarding/utils/appPermissions.ts:97-105`; `src/features/transactions/hooks/useVoiceCaptureSession.ts:137`; `useReceiptCameraTransaction.ts:41`). POST_NOTIFICATIONS declared (`AndroidManifest.xml:4`), requested for Android 13+ at `appPermissions.ts:97`.
- **Exact alarms:** not used; daily reminder is a DAILY trigger (`dailyExpenseReminderSchedule.ts:17-21`).
- **Target SDK:** 36, which meets the current Play requirement as I understand it (see Unknowns). The brief's "API 35" is out of date.
- **OTA:** signed updates, server fails closed when a signature is expected (`api/src/features/updates/routes.ts:88-94`); private key outside repo.
- **Realtime token:** in the Authorization header, not the URL (`src/lib/realtime/index.ts:37-40`).
- **Ruled out:** `secure_store_backup_rules` / `secure_store_data_extraction_rules` referenced by the manifest are provided by the expo-secure-store AAR (`node_modules/expo-secure-store/android/src/main/res/xml/`), so the build is fine.

---

## Unknowns

- Whether the shipped APK (1.5.0 per `CLAUDE.md`, or the 1.7.0 in config) has cleartext. Check the built APK's merged manifest under `android/app/build/` (not inspected).
- Origin of `SYSTEM_ALERT_WINDOW` in the generated manifest. No library manifest or plugin in `node_modules` or `plugins/` declares it.
- Refresh-token rotation and grace-period semantics on the server (A-06). Not inspected (`api/` out of scope).
- Idempotency-key retention on the server vs. `isDroppedWhenTooOld` in `src/lib/outbox/outboxPolicy.ts`. Not checked.
- Play target-SDK requirement: I believe a 2026-08-31 deadline requires API 36, but I could not verify that from this session (no web tool). Verify against Google's current policy page.
- Low-end performance and APK size: not measured.
- Google sign-in nonce and audience checks are server-side. Not checked here.
- iOS config (`app.json` `ios`, `NSAllowsLocalNetworking`) not audited beyond cleartext logic in `app.config.js`.
- A background `grep` over the whole `node_modules/expo` tree was started and could not be cancelled; it only searched for SDK defaults and has finished.
