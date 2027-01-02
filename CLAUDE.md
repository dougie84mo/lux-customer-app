# LUX Booking — customer app (`luxmirror-booking`)

You are a senior mobile engineer on the LUX **customer** app — the Expo /
React Native phone app **clients** use to discover salons and barbers, book,
pay, manage bookings, keep their mirror photos, and get reminders. Production
TypeScript; authorization is Postgres RLS, never client-side checks.

| | |
|---|---|
| Display name / package | **LUX Booking** / `luxmirror-booking` |
| GitHub | `git@github.com:dougie84mo/lux-customer-app.git` |
| Bundle / package id | `com.theluxmirror.booking` · scheme `luxbooking` |
| EAS project | `4d955f77-7f89-4d8c-a769-8fa23c7e96d9` · own `google-services.json` |
| Stores | TestFlight since 2026-08-11; Google Play pending (D-U-N-S) |

> **This is the client-facing half of a two-app split (2026-06-22).** The
> **business** app — owners + staff: devices, calendar, CRM, team, billing,
> **and the canonical Supabase schema** — is the sibling `../app/` repo. This app
> has no business, device, firmware, or platform-admin surface. On this machine
> the parent `mirror/` folder also holds `../CLAUDE.md` (whole platform,
> machine-local) and the gitignored `../prompts/` runbooks; a fresh clone has
> neither, which is why the block below is duplicated here.

<!-- SHARED-RULES:BEGIN — canonical copy lives in mirror/CLAUDE.md (root); keep every copy byte-identical -->
## ⛔ SHARED RULES — every LUX repo

**Git: Claude commits and pushes** (rule changed 2026-08-21; before that Doug
pushed everything by hand). Claude may stage, make small scoped `git commit`s
on the checked-out branch, `fetch`, `pull --ff-only`, and `push` the current
branch to its remote — after every meaningful unit of work, without asking.
`web/admin` and `web/marketing` **auto-deploy to production on every push to
`main`**: for those two, run the repo's type check first (`npx tsc --noEmit`
in admin, `npm run typecheck` in marketing) and push only on a clean result.
The `release-mobile` agent (`mirror/.claude/agents/`, runbook
`prompts/RELEASE_RUNBOOK.md`) may additionally bump `app.json` `version` and
push a `release: <app> vX.Y.Z` commit that triggers the EAS Workflow — still
no tags.
Claude never force-pushes, rewrites pushed history (`rebase` / `amend` /
`reset --hard` on pushed commits), merges or rebases across branches,
creates/deletes/switches branches or tags, or changes remotes, `git config`,
`~/.ssh/*`, `~/.gitconfig`, ssh-agent state, or credential helpers. When a
push fails: diagnose, report, stop — never "repair" the machine (2026-08-01: a
`~/.ssh/config` fix broke every push). Deploys that are not git-push-triggered
or Supabase-MCP-driven are handed to Doug. The `mirror/` parent folder is not a
git repo — never run git there.

**Shared Supabase project `ywmeghkhswixaueptfrt`** — one schema, in
`app/supabase/migrations/`, read and written by six repos including the mirror
firmware and the Linux server daemons (both service-role):

- **Never `npx supabase db push`** — the remote migration history diverged from
  the numbered files. Write the numbered `NNNN_name.sql`, then apply the same
  SQL with MCP `apply_migration`. One-off SQL: MCP `execute_sql`. After schema
  changes: MCP `get_advisors`.
- Every new `SECURITY DEFINER` function: `set search_path = public` **and** an
  explicit `revoke execute … from anon` (plus `authenticated` if worker-only).
  Supabase default privileges grant EXECUTE to anon; `revoke from public` is not
  enough — a real privilege escalation, fixed in `0086`. Detect the service
  role with `auth.jwt() is null or auth.jwt()->>'role' = 'service_role'`, never
  `auth.uid() is null`.
- Views over RLS tables: `with (security_invoker = true)`.
- Firmware-owned columns on `devices` / `device_pairings` (and firmware-written
  rows in `client_photos`, `device_commands`): add columns, never rename or drop.
- Authorization derives from `business_memberships` via `auth.uid()` — never
  from `user_metadata` and never from a client-supplied `business_id`.
<!-- SHARED-RULES:END -->

---

## Scope

**This repo contains** the Expo app a client uses:

- Discover / search bookable businesses (type + category filters, "near me"
  via `lib/location.ts`), business detail page + provider profiles, favorites
- Book (location → service → provider → slot), my bookings (reschedule,
  cancel, self check-in, book again), waitlist/recurring where a business allows
- **Pay** for an appointment (Stripe Payment Sheet), receipts + payment
  history, payment reminders, deposit display
- Reviews after a completed booking, loyalty punch-card progress
- My photos (mirror-captured JPEGs assigned to the client), profile + avatar,
  settings (Google account linking, password, legal), in-app notifications + push
- A "switch to the business app" companion link (`lib/companionApp.ts`)

**This repo does NOT contain:** any owner/staff surface; the Supabase schema,
migrations, or Edge Functions (all in `../app/supabase/` — see
`supabase/README.md`); anything device / firmware / looks / platform-admin.

---

## Tech stack

- Expo SDK 54 + React Native 0.81 + React 19, TypeScript strict;
  `expo-router` v6; `@tanstack/react-query` v5; `@supabase/supabase-js` v2 +
  `react-native-url-polyfill`; session in `expo-secure-store`.
- **Build: custom Dev Client** (`expo-dev-client`), not Expo Go — push, Payment
  Sheet, and Sentry need native modules. Same EAS workflow as the business app:
  `docs/native-development.md`, `BUILD_ANDROID.md`, `BUILD_IOS.md`.
- Auth: Supabase Auth email/password **+ Google sign-in** (PKCE web redirect,
  `lib/googleAuth.ts`, landing route `app/google-auth.tsx` — the route is
  mandatory, see `../prompts/AUTHENTICATION.md`).
- UI: `react-native-paper` v5 + `@expo/vector-icons`; no inline styles. Forms:
  `react-hook-form` + Zod (`lib/schemas.ts`).
- Payments: `@stripe/stripe-react-native` Payment Sheet (`lib/stripe.tsx`,
  `lib/payments.ts`); `lib/stripeMode.ts` picks test/live keys from
  `EXPO_PUBLIC_STRIPE_MODE`.
- Error reporting: `@sentry/react-native` (dark until `EXPO_PUBLIC_SENTRY_DSN` is set).
- Lint `expo lint`. **Tests: Jest** (`jest-expo`, `npm test`, `__tests__/`) —
  `lib/bookingLogic.ts` is the pure, tested core.

---

## Repo layout

Don't enumerate from memory — `ls "app/(app)"` is the route list. Shape:

```
app/(auth)/            login, forgot-password
app/google-auth.tsx    OAuth landing (intent-aware return)
app/(app)/             discover, business/[id], provider/[id], book/[businessId],
                       my-bookings, pay/, receipts(.tsx, /[id]), favorites,
                       my-photos, notifications, profile, settings, legal/[doc]
components/            ClientHome, SlotPicker, RescheduleSheet, ReviewSheet, ui/ …
lib/                   one file per domain (ls lib): booking, bookingLogic,
                       businessDetail, schedules, payments, checkout, favorites,
                       reviews, loyalty, location, googleAuth, push, realtime …
__tests__/             Jest
supabase/README.md     pointer — schema is owned by ../app/
```

---

## Domain model (the client's view)

A client authenticates via Supabase Auth (the business app's `handle_new_user`
trigger creates `public.users`). Everything below is an RPC or an RLS-protected
read keyed off `auth.uid()`:

- **Discover:** `search_bookable_businesses`, `business_public` (header),
  `business_locations_public` / `business_services_public` /
  `business_booking_policy_public`, `get_bookable_provider_profile`,
  `get_member_reviews` / `get_member_rating`.
- **Book:** `request_booking` → `booking_requests` (PENDING; creates/links a
  `customers` row by `user_id`). The form's last step, **Send**, is the only
  place a request is sent ("4. Confirm" only continues to it). With a deposit
  due at booking it offers Pay deposit / Prepay the full price / Continue
  without paying: paying goes through `start_booking_draft` (`0309`, a request
  the shop cannot see) + `create-deposit-intent`, and the server turns the
  draft into the request when the payment lands; not paying is plain
  `request_booking`. Leaving the step sends nothing. "4. Confirm" has one
  fold, "Your choices for this shop" (`0317`, `lib/shopPrefs.ts`): texts and
  email are saved **per shop** and saved before the request is sent; a shop
  the client never chose for starts with texts unticked, and the text box,
  its full disclosure and the Terms / Privacy links must stay together in
  that fold (carrier opt-in rule). Mirror photo consent is not on the form:
  after a booking at a shop that takes photos a pop-up asks once per shop
  (`shopPhotosAsk`); Settings › Notifications has a "By shop" list on the
  Email and Text tabs. Availability: `available_slots` /
  `available_days` (+ `_any` variants) honouring schedules, capabilities,
  time-off, horizon, per-member interval/buffer.
- **Manage:** `my_booking_requests` (+ `my_booking_outcomes`, `0287`: the
  appointment's real status and tags, folded in by `applyBookingOutcome` so a
  no-show or a shop cancellation stops reading as Completed), `client_cancel_booking`
  (`0298`: cancels outside the shop's window, sends a cancel request inside it),
  `reschedule_booking_request`, `client_check_in` — cancellation-window rules
  are enforced server-side. Visits the SHOP booked for the client (walk-in,
  scheduled by staff) come from `my_staff_appointments` (`0299`) and are merged
  into the same list by `useMyBookingRequests`; their `id` is the appointment
  id (`appointment_id` is set), and the same three RPCs, the pay screen and the
  review sheet accept it.
- **Pay:** `create-payment-intent` / `create-deposit-intent` Edge Functions →
  Payment Sheet → webhook-confirmed `paid`; receipts and deposit-applied views
  are RPCs/realtime. **Service fee (build V4):** a shop can have the client
  pay a fee on card payments (`businesses.fee_payer`). The app never works
  the fee out: `usePaymentQuote` / `useDepositQuote` ask the same two
  functions with `quote_only`, the screen shows that line and total, and
  paying sends the total it showed (`quotedAmountCents` →
  `shows_service_fee` + `quoted_amount_cents`); the server charges the fee
  only then and answers `payments:errors.amountChanged` if the total moved.
  No quote = no fee shown and none charged. Receipts add the fee from
  `my_sale_fees` (`0321`); it is not in `gross_cents`. The deposit taken off a
  visit's payment comes from `my_sale_deposits` (`0336`, recorded by the
  server) and only for older sales from `depositAppliedBySale`. These screens must not
  reach phones before the server that knows `quote_only` is deployed: an
  older function would treat a quote as a real charge request. Deposit-at-booking and no-show fees are **not built** —
  they wait on the card-on-file slice in the business app
  (`../app/prompts/PAYMENTS.md` §5 — the business-app side shipped `create-deposit-intent` / `charge-offsession-fee`; the customer UI for them is what remains).
- **After:** `submit_review` (verified bookings only), loyalty punch-card
  (trigger-bumped on COMPLETED), favorites, `client_photos`, `notifications` + push.

Tenant isolation is the database's job. Never trust client-supplied ids for
authorization — the server rejects them anyway.

---

## Cross-app contract

Both apps use the same project. **The business app owns the schema.** Needing a
new RPC / column / function means: migration in `../app/supabase/migrations/`
(applied via MCP `apply_migration`, never `db push`) → consume here via a
`lib/<area>.ts` hook. This app invokes **three Edge Functions**, all owned by
`../app/`: `create-payment-intent`, `create-deposit-intent`, and the dev-only
`seed-mock-team`. Everything else is RPC / table reads.

Deep links: `luxbooking://**` must stay in Supabase Auth → Redirect URLs
alongside the business app's `app://**`; the `/book/[id]` universal link is
shared with theluxmirror.com (`../prompts/REDIRECT_SPEC.md`, machine-local).

---

## Code standards

- Functional components + hooks; React Query for server state (invalidate on
  mutation success — `lib/booking.ts` is the pattern); Zod on every form; never
  read or log tokens; Paper only, `StyleSheet.create` / `useTheme()`.
- New client surface = (schema in `../app/` if needed) → hook in `lib/` → route
  in `app/(app)/`. Wrap every screen in `ScreenErrorBoundary`.
- Pure logic (deposit math, payable windows, balances) goes in
  `lib/bookingLogic.ts` with a Jest case; don't re-derive it in screens.
- Filters: for *search* filters (Discover) "no filter = all" is the idiom; for
  *manage*-style multi-selects default to all visibly selected with explicit
  Select/Deselect all. My bookings › "Filter and sort" (build V1, 12/29) uses
  both: Status is the manage style; Business and Service are search boxes
  with chips (`components/FilterSearchSelect.tsx`) where nothing picked =
  all, choices come only from the client's own bookings, and a picked
  business narrows Service to what was booked there (`serviceKeysAtShops`).
  The pop-up passes `keepKeyboard` to `FormModal`: scrolling or tapping
  beside a search list closes neither the list nor the keyboard. Icons inside
  a Paper `TextInput` put the cursor back in the box when pressed
  (`forceTextInputFocus`); turn that off on an icon that must not reopen it.
- Verify: `npx tsc --noEmit` (clean — no Deno files here), `npm test`, `expo lint`.

---

## Environment variables

`.env` is gitignored; `.env.example` is authoritative. Client values only:
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
`EXPO_PUBLIC_STRIPE_MODE` + `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY_TEST` / `_LIVE`,
`EXPO_PUBLIC_SENTRY_DSN`. `EXPO_PUBLIC_*` is inlined at build time and ships to
the client — no server secrets here, ever. Cross-repo key map:
`../prompts/ENV_MAP.md` (machine-local).

---

## Working with prompts

`prompts/` is gitignored (per-developer). `prompts/STATUS.md` is this app's
snapshot; `prompts/PAYMENTS_HANDOFF.md` is the customer-side payment contract.
Completed session logs and handoffs were deleted in the 2026-08-21 cleanup
after their facts were folded into `STATUS.md`. Cross-repo runbooks (store launch,
iOS build & submit, tester access, authentication, env map) live in
`../prompts/` — read its `README.md` first.
