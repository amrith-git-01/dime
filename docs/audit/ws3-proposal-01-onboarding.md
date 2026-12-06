# WS3 proposal 1: onboarding (Welcome to first Home)

Status (2026-12-06):
- **Screen 0, Welcome: approved by the owner**, with the changes listed below. Items 1-3 implemented on 2026-12-06 (uncommitted). Item 4, the terms line, waits for the Terms and Privacy Policy pages and the acceptance fields in the API (WS1 G7).
- **Screen 1, Setup: approved by the owner** (v2). One screen replaces the old profile and goal steps.

No code changes until the whole proposal is approved.

Inputs: `ws3-ux-review.md` (UX-01 to UX-09, Top 6-7), `PRODUCTION_READINESS_AUDIT.md` §11 (GL-01, GL-10, GL-14, GL-17, GL-19, GL-24), screenshots `ws3-shots/02-24`.

## What is wrong today

| Problem | Evidence |
|---|---|
| Nothing global is asked. Currency is always saved as INR; country, locale and timezone are never set. | UX-06, GL-01, GL-14, `useProfileSetupScreenModel.ts:100` |
| The Welcome copy speaks to India only: "every rupee", ₹ and Indian brands in the reel. | UX-02, [02-03] |
| The reel can be swiped, but nothing shows it; users don't know they can move between scenes. | Owner feedback, `FeatureReel.tsx:114` |
| No terms or privacy acceptance is shown or recorded at sign-up. | GL-24 |
| Setup doesn't look like Welcome: grey floating cards on a blank page, no logo, no tinted panel, a different button layout. | [02] vs [04], [08] |
| The "username" rule (`[a-zA-Z0-9_]{3,20}`) blocks real names ("José Álvarez", "山田太郎"). It isn't unique and is only a greeting and email name. | `user-profile/schemas.ts:13`, `email/service.ts:58` |
| The goal step adds a screen but barely changes anything; the goal is stored on the device only. | UX-05, [08-11] |
| Finishing is all-or-nothing: the avatar upload runs first and a failure blocks even Skip. | F-10 |
| After finishing: a full-screen spinner, a tour that starts by itself, then a checklist that repeats it. | UX-07, UX-09 |

## New flow

```
Welcome ──Google──▶ Setup (one screen) ──Start──▶ Home
6-scene reel         name + region              Get started card
chevrons             all prefilled              no auto tour
terms line
```

A new user taps **Continue with Google** and then **Start using Dime**: two taps to Home when the prefilled values are right.

## Screen 0. Welcome (approved)

Keep the current screen: Dime logo, tinted reel panel, the six scenes ("Just say it", "Snap the receipt", "Add it in seconds", "Know what's left", "See where it went", "Ask anything"), 3.5 s autoplay, the segmented progress bar, headline, subhead and Google button.

Approved changes:

1. **Chevrons instead of swipe.** Remove the swipe gesture (the `Gesture.Pan` in `FeatureReel.tsx:114`). Add `<` and `>` buttons at the lower right of the reel panel, below the progress bar on the caption row's right.
   - At least 44 dp touch targets.
   - Tapping jumps one scene and restarts its 3.5 s timer; autoplay continues.
   - `>` on the last scene goes to the first; `<` on the first goes to the last.
   - Reduced motion: no autoplay; the chevrons move between scenes.
   - Screen reader labels "Previous feature" and "Next feature". The existing adjustable action stays.
   - Hold to pause stays as it is.
2. **Local amounts in the reel.** Amounts use the device locale's currency (£3.40 for a UK phone, ₹120 for an Indian one). Merchants are neutral (Coffee, Groceries, Rent, Transport) instead of Smoor and Swiggy (GL-17, GL-19).
3. **Headline:** "Know where your money goes". Subhead unchanged: "Log it in seconds. Watch your month take shape."
4. **Terms line** under the button: "By continuing you agree to the Terms and confirm you've read the Privacy Policy. You must be 18 or older." The links open in the in-app browser. The app sends `terms_version` and `privacy_version` at sign-in; the server stores them with `accepted_at` (GL-24). Counsel to confirm this meets DPDP; if not, a checkbox goes here.
5. Room for "Continue with Apple" under the Google button later (iOS-ready, §10.4). Not built now.

## Screen 1. Setup (approved)

Same layout as Welcome, so the two read as one flow:

- **Top:** Dime logo top-left, and the same tinted panel with rounded bottom corners. The panel is shorter than on Welcome, about 40% of the height.
- **Inside the panel:** a white card in the reel's style, showing a **live preview of their Home**: their avatar, "Good afternoon, José", and "This month £1,234.56". It updates as they edit the name or change the currency, so they see their formatting before they commit. The caption under the card reads "This is how Dime will look".
- **Below the panel:** a headline in Welcome's size, **"Make Dime yours"**, and the subhead "Check these look right. You can change them later in Settings."
- **Fields** (all prefilled, so the button is always enabled):
  - **Name:** prefilled from the Google account's first name; any script, spaces allowed, 1-40 characters; autocorrect off. The only error is "Enter a name", in the error colour.
  - **Country**, **Currency** and **Time zone:** one grouped card, three rows, each showing the detected value with a chevron. A tap opens a searchable bottom sheet. Currency defaults from the country. A one-line note under the card: "One currency for everything. Changing it later relabels amounts, it doesn't convert them."
- **Avatar:** the Google profile photo if there is one, otherwise initials on a colour. Tapping the avatar in the preview card opens the random-avatar picker. It is optional and is never uploaded before Home opens.
- **Button:** the same full-width pill as Welcome, **"Start using Dime"**. Under it, a text link "Not you? Sign out".
- **Keyboard:** while typing the name, the panel collapses so the field and button stay visible.
- **Back:** hardware Back asks "Leave setup? You'll be signed out."
- **Language:** no picker until G6 ships (question 8). The app follows the device language where a translation exists.

What is collected here and where:

| What | Where |
|---|---|
| Terms and privacy acceptance, age | Welcome (terms line) |
| Name, avatar | Setup |
| Country, currency, time zone, locale | Setup (locale is read from the device, not shown) |
| Monthly budget | Get started → "Set your monthly budget" |
| Weekly email | Off by default; offered once after the first week, and in Settings |
| Notifications, camera, microphone | Asked in context, as today |

### Finishing

- One blocking call: `PUT /api/v1/me/profile` with name, currency, country, locale and timezone. The button shows a loading state. On failure: "Couldn't finish setup. Check your connection and try again." Everything typed is kept.
- The avatar upload runs after Home opens; a failure never blocks (fixes F-10).
- No full-screen spinner after setup.

### First Home

- No automatic tour. The Get started card comes first, with "Log your first expense" marked "Start here".
- The card's footer offers "Take a 1-minute tour". Tour progress is stored on the server (`/me/onboarding-progress`), so a second device doesn't replay it.

## What this removes

- The goal step, the device-only goal storage (`lib/onboarding/goalStorage`) and "Save for something".
- The username rules and their four error messages.
- Swiping the reel.
- The automatic first-run tour and the post-setup spinner.
- The hard-coded INR in `useProfileSetupScreenModel.ts:100`.

## Changes behind the screens (for the implementation brief)

| Area | Change | Ties to |
|---|---|---|
| API `PUT /me/profile` | Name: Unicode, 1-40 chars, trimmed (column stays `username`; rename later). Add `country` (ISO 3166-1), `locale` (BCP 47), `timezone` (IANA); validate `currency` against ISO 4217. | GL-01, GL-14, G1 |
| API `POST /auth/google` | Accept and store `terms_version`, `privacy_version`, `accepted_at`. | GL-24, G7 |
| API settings | Weekly email defaults to off for new accounts. | GL-24 |
| Migration | `users.country`, `users.locale`, acceptance columns. Existing users: country IN, locale en-IN, timezone backfilled to IST. | GL-10 |
| App, Welcome | Remove the pan gesture, add chevrons, localise reel amounts and merchants, new headline, terms line. | Owner, GL-17, GL-19 |
| App, Setup | One screen in Welcome's layout; `expo-localization`; country, currency and time-zone sheets; live preview card; built on the WS3 design foundation (type scale that survives 200%). | GL-14, UX-54 |
| App, Home | The tour no longer auto-starts; seen state read from the server. | UX-07, UX-09 |

The preview card's formatting depends on WS1 G1 (currency exponent and formatter). The screens can be built in parallel against a stubbed formatter.

## Acceptance checks

- The reel can't be swiped. The chevrons move one scene each, wrap at both ends, and restart the timer. With reduced motion on, the reel doesn't autoplay.
- A UK device: Google, then "Start using Dime" reaches Home with GBP, GB, Europe/London, en-GB saved.
- A Japanese-locale device: the preview shows ¥ with no decimals.
- The names "José Álvarez" and "山田太郎" are accepted.
- Offline at "Start using Dime": an error, nothing lost. A failing avatar upload doesn't block.
- The account row has `terms_version`, `privacy_version` and `accepted_at`.
- 200% font and dark mode: no clipped text on either screen. The keyboard never hides the button.
- A second device signs in and lands on Home with no setup and no tour.

## Decisions

Approved (2026-12-06):
- Keep the six-scene Welcome reel.
- Replace swipe with `<` `>` chevrons.
- No third screen: drop the goal step.
- One Setup screen in Welcome's layout, as described above, including the display name prefilled from Google in place of the username.

Still open:
1. No automatic tour; offer it from the Get started card.
2. Terms accepted through the line under the Google button rather than a checkbox (pending counsel).
