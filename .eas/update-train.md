# LUX Booking — update trains

OTA-only releases to the installed store builds (channel `production`).
Publish with `node scripts/release-train.mjs update` from this repo: zero builds, zero EAS
workflow minutes. The newest `## ` heading becomes the update message.
Policy: `prompts/RELEASE_RUNBOOK.md` "Release trains" (machine-local).

**Queued for the next build train — Spanish iOS permission prompts.** The text is
ready in `native-locales/es.json` (not yet wired, so the native fingerprint and OTA
trains are unaffected). On build day, add this to `app.json` under `"expo"`, then bump
the version and run the build train:

    "locales": { "es": "./native-locales/es.json" }

Afterwards, check with `npx expo config --type introspect` that `locales.es` resolves.
Android needs nothing: it shows its own system wording, already in the phone's language.

## 2026-09-13 — runtime 1.0.4 (since build commit 8fcdd78)

- f44bb16 Settings is a sectioned hub like the business app; Mirror photos and Account & sign-in are their own screens.
- b2aaaee Text messages switch refreshes on focus and foreground and says when you replied STOP; the booking step stops re-offering texts after a STOP.

## 2026-09-30 — runtime 1.0.4 (since update train b5bce94)

- a772417 i18n setup: i18next, locale-aware formatters, language picker, users.locale sync.
- 9ebc4e2 The whole app in English + Spanish (conventions in docs/i18n.md).
- Not in this train: Spanish permission prompts (app.json locales) are a native change, queued for the next build train.

## 2026-10-02 — runtime 1.0.4 (since update train 736d347)

- e8ac3e4 Standard service categories are translated (Spanish labels on Discover and the business page).

## 2026-10-30 — runtime 1.0.4 (since update train 5d6c305)

- 2e40024 One flat Account hub laid out like the business app's Settings.
- d50d9e7 Spanish iOS permission prompts land as `native-locales/es.json` only; `app.json` is untouched, so nothing native ships here. Still queued for the next build train (wire `locales.es` on build day, see the note above).

## 2026-11-05 — runtime 1.0.4 (since update train 4d41e1f)

- 2889533 Toggles redrawn (violet with a check when on, outlined grey when off), same component as the business app.

## 2026-11-10 — runtime 1.0.4 (since update train c39e333)

- 61ea912 Settings › Mirror photos: "Help improve LUX's hairstyle AI" (off by default, full consent text); a line on the booking screen when the salon takes part (cloud 0236).
- 5a8ccdf live-stream consent screens ride along hidden (LIVE_STREAMING_UI_ENABLED = false).

## 2026-11-22 — runtime 1.0.4 (since a0fe38b)

- b2f8053 Account › Help & Support: "System status" opens a screen inside the app (overall state, a live check from this phone, each service) instead of the browser. New row "My requests": the messages you sent to support and whether each is New, Answered or Resolved; "View my requests" on the sent confirmation (cloud 0267, applied).

## 2026-11-23 — runtime 1.0.4 (since 346f22f)

- f2a1b6e Walk in: when nobody can take a walk-in (no one on shift within the hour, or today is full) the screen says so right away with "Book an appointment instead", before the service step.

## 2026-11-23 (2) — runtime 1.0.4 (since update train a64703a)

- 052707a Help center inside the app: Account › Help & Support › "Help center" opens native screens (article list + article) for LUX Booking's articles, read from theluxmirror.com/api/help/<lang>, with an offline copy kept on the phone; "Contact support" from an article carries the article id.

## 2026-11-24 — runtime 1.0.4 (since update train 1b2f0f5)

- 4658465, eaaab50 (committed 11/23 night, not yet published): My requests opens a conversation with LUX Support replies and a reply box, with an unread badge; Contact support topic is a dropdown. Cloud 0268 applied.
- bb986e3 Support replies show who answered: a reply is labelled "<first name> (LUX Support)", and the push and the email use the same name. Settings › Notifications › App has a new "Support replies" switch for that push (on by default; the email copy is always sent). Cloud 0269 applied.

## 2026-11-26 — runtime 1.0.4 (since update train 75f4c4f)

- 8521be3 Account › Help & Support: "Help center" and "System status" open the website in the browser again. "Contact support" and "My requests" stay inside the app.
- 2d147cd Keyboard-safe form sheet kit added (no screen uses it yet; nothing visible).

## 2026-11-28 — runtime 1.0.4 (since update train afab1f8)

- 05cc498 Signing out and in as a different account no longer shows the previous account's bookings and account items: the app drops everything it had in memory when the signed-in account changes.
- 50813fa, c6d33ec, c30404d Android only: forms keep the focused field above the keyboard (Contact support, sign in, profile, pay, the booking steps, the review sheet). iPhone screens render as before.

## 2026-11-28 (2) — runtime 1.0.4 (since update train 6469bba)

- db7a872 Notifications follow whoever is signed in on the phone: signing in takes over the phone's push registration (it was refused for the second account on a phone), and Sign out releases it. Needs migration 0271 (applied).

## 2026-11-29 (1) — runtime 1.0.4 (since update train c80d767)

- 03436b4 Account: Help center, System status and the other website links open in the phone's default browser (Chrome if that is your default) instead of a browser sheet inside the app.

## 2026-12-03 (1) — runtime 1.0.4 (since 6c320c1)

- c6a66ae Account > My requests no longer crashes in dark mode ("Unable to parse color from string"). The same fix covers the status chips on My bookings and Receipts.

## 2026-12-04 (1) — runtime 1.0.4 (since b910d10)

- 922f8d2 Pay: a shop with no payment account now shows "This shop isn't taking payments in the app yet. You can pay at the shop." instead of the raw server error (en + es).
- 150e67f Pay now and the pay reminder are hidden for shops that can't take in-app payments (seed shops, shops still onboarding) — server check 0281.

## 2026-12-05 (1) — runtime 1.0.4 (since 95a5f78)

- 448fc2d Sign-in screen says "LUX Booking" with the subtitle "Sign in to book and manage your appointments" instead of the business app text (en + es).

## 2026-12-05 (2) — runtime 1.0.4 (since 4074442)

- f19583f Settings → Notifications → Text, and the text opt-in on the booking screen: if you replied STOP to one of our texts, a red note explains texts are blocked until you send START, with a Text START button that opens Messages ready to send.

## 2026-12-06 (1) — runtime 1.0.4 (since adbef50)

- a33f731 My bookings: a no-show shows as "No-show" and a shop cancellation as cancelled by the shop, instead of "attended".
- 8b9ddbb Discover: the five new business types (Nail salon, Lash & brow, Tattoo & piercing, Med spa, Other) and their service categories.
- a677b24 Settings → Notifications: Payments category, and the same categories on App, Email and Text. The payments text switch stays hidden until the carrier approves the samples.

## 2026-12-14 — runtime 1.0.4 (since d5a897a)

- ea516bc Account → Sign out ends the session on this phone only; other phones signed in to the same account stay signed in. A phone whose session was ended elsewhere goes to the sign-in screen with "You were signed out. Sign in again to continue." instead of a raw "unauthenticated" error. New en/es strings. (R1)
- 43e8254 My bookings: "Cancel booking" inside the shop's cancellation window no longer just says to contact the business. Nothing is cancelled; the shop is told, and the message reads "Your cancel request was sent to <shop>. They'll confirm with you." A second tap reads "You already asked <shop> to cancel this booking. They'll confirm with you." Outside the window it cancels as before. New en/es strings. Needs migration 0298 (applied). (R2.5)
- 2dfc7dc Booking: after a booking is sent, the next booking at the same shop starts with an empty form (it kept the last service, provider, time and notes). An unfinished booking is kept when you back out and return. The deposit and pay screens no longer carry "paid" or the tip into the next booking.
- a3467e7 My bookings: visits the shop booked for you (walk-ins, appointments staff scheduled, repeating visits) now appear, with the same wording: Confirmed, Cancelled, No-show, Completed. Reschedule, Cancel booking, I'm here, Pay now, Leave a review and Book again work on them; a visit that has started or finished no longer offers Reschedule, Cancel booking or I'm here. Needs migration 0299 (applied).
- b2a28db My bookings: a walk-in the shop accepted shows once, as a booking card with a "Walk-in" label and its real outcome (No-show, Completed), instead of a walk-in card that only said "You're in". A walk-in still waiting for an answer keeps its own card.

## 2026-12-14 (2) — runtime 1.0.4 (since 8029198)

- bf528b6 My bookings: "I'm here" is not offered before the appointment's own day (it showed from 12 hours before, so a morning booking could be checked in to the evening before). The server refuses too: "You can check in on the day of your appointment." Migration 0301 (applied).

## 2026-12-16 — runtime 1.0.4 (since 543a878)

- e2b01be My bookings > Reschedule: a confirmed booking can move to a time that overlaps its own current slot; the list is for the assigned team member, which is who the move keeps. Migration 0304 (applied).
- 83c4a32 Book again (and a service tapped on the shop's page) opens the booking form on "2. Provider" with the service chosen; it stays on "1. Service" if the service is gone or the shop has several locations. (R2.32)
- c5ad15c My bookings: Upcoming lists the soonest visit first; Past stays newest first; All shows upcoming, then past.

## 2026-12-16 (2) — runtime 1.0.4 (since 380450f)

- bfe3efb My bookings > Reschedule: the sheet is tall (85% of the screen); the day chips show weekday, day and month again on iPhone (they were cut down to the month). (R2.37)
- 091fa9a My bookings: a cancelled or declined visit stays under Upcoming, labelled, until its day has passed, then moves to Past; its menu offers only Book again; the Upcoming count is live visits only. (R2.39)
- dae86f5 My bookings order: Upcoming soonest first, Past newest first, All one list with the latest date first.
- 074e675 Pay: the top of the summary card shows the shop, the visit's date and time and "with <provider>". (R2.41)
- 7180827 Leave a review (and the delete-account confirmation): the dialog stays above the keyboard on iPhone, and a tap on a blank part of it puts the keyboard away. (R2.42)

## 2026-12-17 — runtime 1.0.4 (since d2397b0)

- f092ced My bookings: the three tabs (Upcoming, Past, All) show their labels in full; the icons are gone.
- d69c9ac My bookings: a request that still owes a required deposit says "Not confirmed until the deposit is paid." and has a "Pay deposit" button; the deposit screen says the same. (R2.34)
- 452e607 Book > Confirm: the required agreement comes first in a bold card, then the deposit, then the two optional choices (text messages, mirror photos) with the extra explanation folded behind a "more" line. The consent wording is unchanged. (R2.34)
- 0f11064 Notifications: an expired booking request (deposit not paid in 24 hours) has its own icon.
- 10e0106 Shared dialog kit kept in step with LUX Mirror (no visible change here).

## 2026-12-19 — runtime 1.0.4 (since fc04023)

- 7beddb7 Booking form: a new last step, "5. Send", is the only place a request is sent.
- bab2055 Book > Filters: chip sections in a tall dialog with a narrow Reset / Done strip.

## 2026-12-20 — runtime 1.0.4 (since 8230bc1)

- ea842c1 Sign-in: the title and the line under it are centered.
- bc6e9f7 Sign out right away when the session was ended on the server.
- 35fabbf Update password, Reset password: ask for the authenticator code when needed.
- b96cdcc Show / hide eye on every password field.
- b8a4571 Reset password: stays on the screen when Auth refuses the new password.
- 31bcfbc Receipts: a payment the shop recorded is labelled "Paid at the shop". (server half applied: 0310)
- 6cd7208 Notifications > Email: the note no longer says receipts are always sent.

## 2026-12-20 (2) — runtime 1.0.4 (since 1fade59): R6 refinement, seats and plans

- 28df373 Support request: shows its state; header subtitles that never drew are dropped.

## 2026-12-21 — runtime 1.0.4 (since 3c5e863): R4–R7 refinement fixes (12/21)

- a41430a Password: its own page under Account & sign-in.
- 1dde7d2 HeaderNote: optional link at the end of the line (kept identical to the business app).

## 2026-12-21 (2) — runtime 1.0.4 (since 8f58548): R4–R7 follow-ups (12/21 late)

- b52675e Password page: the result is a line above the button.

## 2026-12-22 — runtime 1.0.4 (since aefce56): R4 and R7 fixes (12/22)

- 1a17fbd Google sign-in: always asks which account to use.

## 2026-12-28 — runtime 1.0.4 (since 96944f8): Shop website 12/28

- 1cc024f Shop page shows the business website as a link when the shop has one. Needs migration 0316.

## 2026-12-29 — runtime 1.0.4 (since 0609edc): Bookings filter, per-shop choices and Spanish receipts 12/29 (build V1, V2, V3)

- 6ba3161 Bookings: a filter button opens "Filter and sort" (Sort, Status, Business, Service).
- 0f382f4 Bell list: the payment receipt is shown in the app language.
- decff02 Booking, Confirm step: one fold-down "Your choices for this shop" (texts, email, mirror photos) with a green / orange status line; texts and email saved per shop; a mirror photo pop-up after the first booking at a shop; "By shop" lists under Settings > Notifications. Needs migration 0317 (applied). Not yet seen on a phone.

## 2026-12-29 (2) — runtime 1.0.4 (since cbe4e82): Bookings search filter, Service fee screens and Account wording 12/29 (build V1, V4)

- 6fe65bc, f9edaf1, 0405789, d831865 My bookings, "Filter and sort": Business and Service are search boxes with chips (nothing picked = all); the list and the keyboard stay open on scroll and on a tap beside them; "Hide keyboard" and the keyboard's Done key hide the keyboard; with a business picked, Service offers only that business's services. Passed on the S23 12/29.
- 1052d76, 590b0b6, a08f758 Build V4, client side: a "Service fee" line on the pay screen and both deposit screens when the shop has the client pay it, the fee on receipts and on the Paid screen, a visit refunded in part still reads Paid. Server deployed 12/29 (0318-0326, create-payment-intent, create-deposit-intent). Every shop is on "You cover", so no fee shows until an owner changes it. NOT yet proven with a sandbox payment.
- a45ef37 Wording: "Account › Notifications" and "Account › Photos & portfolio" where the text said Settings; Spanish bell list "Cita confirmada".

## 2027-01-01 — runtime 1.0.4 (since 9aec2e4): V2 fixes 1/1 (build V2)

- 5c6e8b2 Booking form: the five steps sit on one row that slides sideways.
- 4fcd62a, 6e4cd61 Wording: "salon" reads "shop" across the app (Spanish "negocio"), including Account › Photos & portfolio "Shops". Business types, consent and legal text unchanged.
- 92bcd8f Booking and reschedule: when the client already holds that time, the message says which booking is in the way, in the app language. Shows only once migration 0327 is applied (NOT applied yet; waits for the V4 payment run).
- eb9ac70 Account › Notifications: a note under a card no longer touches the next card (Email and Text tabs).
- First pass V2.1–V2.28 passed before this update; none of these four changes seen on a phone yet.

## 2027-01-01 (2) — runtime 1.0.4 (since ee64453): V2–V4 test fixes 1/1 (build V)

- 1866f81 Booking form: the steps row keeps its height on a long step (V2.29; iPhone only).
- 2a0dee1 Account › Photos & portfolio: title, spacing, long row titles wrap; done booking steps show a check (V2.34). Spanish portfolio consent paragraph: "salón" reads "negocio" in three places (Doug 1/1; English and the consent version unchanged).
- 3e6e50b My bookings: "Pay deposit" shows without a pull to refresh after a request is sent, moved or cancelled; an incoming push refreshes My bookings (V4.41).
- 2dcb3d4 Payments: the amount charged after a deposit on the Paid screen, the Payments list and the receipt ($36.69, with a "Deposit paid" line; V4.39); the prepay button wraps instead of cutting off (V4.34, V4.42); bold centred titles are full width (V4.7 "You paid Lord is", cause not proven, Android only by the evidence); a visit the shop booked shows its service name in Payments.
- 9d0f9a7 Notifications: "Payment refunded" in both languages, opens that payment's receipt; receipts and refunds have their own icons.
- Server, applied and deployed 1/1 before this update: migrations 0327 (a client cannot hold two bookings at the same time), 0328 (walk-in self-cancel), 0329 (paid notice after a deposit), 0330 (refund notices); notify-fanout v10.
- None of these changes seen on a phone yet; V2, V3 and V4 retests follow on the iPhone.

## 2027-01-02 — runtime 1.0.4 (since ff810cf): Reschedule box error; booking page re-reads the shop's terms (build V)

- a6a9596 V2.38: a refused reschedule ("You already have ... at that time", time just taken, too late to move) is shown inside the "Reschedule" box above the buttons; the box stays open and picking another time clears it.
- a6a9596 V4.61: the booking page reads the shop's deposit and policy again when it comes back into view and when "Continue" is tapped on "4. Confirm". If they changed, it stays on "4. Confirm" with the new terms, asks for the policy tick again and says so.
- Not seen on a phone yet.
