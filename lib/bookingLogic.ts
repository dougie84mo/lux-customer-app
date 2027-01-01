// Pure booking / payment logic — deliberately free of React, React Native, and
// Supabase imports so it can be unit-tested in plain Node and reused across the
// bookings screen, the in-app pay prompt, and the scheduled reminders. All the
// callers below pass their own row types; we use structural ("…Like") shapes so
// this module doesn't depend back on lib/booking.

export type DepositType = 'none' | 'fixed' | 'percent' | 'full';
// Only 'at_request' is implemented (0122); 'on_confirm' was removed — it had no
// charge path on either side.
export type DepositTiming = 'at_request';

export type DepositPolicyLike = {
  deposit_type?: DepositType;
  deposit_value?: number; // fixed → dollars; percent → percent of service price
  deposit_timing?: DepositTiming;
};

// Cents a deposit would charge for a service, mirroring the server's derivation
// (the real amount is server-authoritative; this is for pre-charge display).
// Returns null when no deposit applies.
export function depositAmountCents(
  policy: DepositPolicyLike | null | undefined,
  servicePriceDollars: number | undefined,
): number | null {
  const t = policy?.deposit_type;
  if (!t || t === 'none') return null;
  const price = servicePriceDollars ?? 0;
  if (t === 'full') return Math.round(price * 100);
  if (t === 'fixed') return Math.round((policy?.deposit_value ?? 0) * 100);
  // percent: price(dollars) * value(percent) = cents (price * value/100 * 100).
  return Math.round(price * (policy?.deposit_value ?? 0));
}

// A deposit is taken when one is configured. The timing check is retained as a
// guard for rows written before 0122 narrowed the column to 'at_request'.
// What the confirm step shows about mirror photos (0166/0168):
//   'hidden'   — the shop has not enabled capture; say nothing.
//   'checkbox' — capture is on and the client has no current consent here.
//   'already'  — capture is on and the client already consented (current
//                version); show an informational line, no checkbox.
export type PhotoConsentPrompt = 'hidden' | 'checkbox' | 'already';

export function photoConsentPrompt(
  policy: { photo_capture_enabled?: boolean } | null | undefined,
  existing: { is_current: boolean; consent_version: string | null } | null | undefined,
  currentVersion: string,
): PhotoConsentPrompt {
  if (!policy?.photo_capture_enabled) return 'hidden';
  if (existing?.is_current && existing.consent_version === currentVersion) return 'already';
  return 'checkbox';
}

export function depositAppliesAtBooking(policy: DepositPolicyLike | null | undefined): boolean {
  return (
    !!policy?.deposit_type &&
    policy.deposit_type !== 'none' &&
    policy.deposit_timing === 'at_request'
  );
}

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED';

/** How far a visit has got, when the list knows (visits the shop booked, 0299). */
export type VisitStage = 'in_progress' | 'completed';

export type BookingLike = {
  status: BookingStatus;
  /** Set once the visit has started or finished; absent = not known / not yet. */
  stage?: VisitStage;
  paid: boolean;
  employee_id: string | null;
  service_id: string | null;
  confirmed_start: string | null;
  requested_start: string;
};

// Effective appointment time in epoch ms: the confirmed time if set, else the
// originally requested time.
export function bookingStartMs(b: Pick<BookingLike, 'confirmed_start' | 'requested_start'>): number {
  return new Date(b.confirmed_start ?? b.requested_start).getTime();
}

// Local midnight for a given instant — the calendar-day boundary the bookings
// list uses so an appointment earlier today still counts as "today".
export function startOfDayMs(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// "I'm here" is not offered before the appointment's own calendar day: an
// arrival belongs to that day. Phone time here; client_check_in refuses by the
// shop's day (0301), so the server is the rule and this only hides the button.
export function isAppointmentDayReached(startMs: number, now: number): boolean {
  return startOfDayMs(startMs) <= now;
}

/** What became of the appointment behind a booking (my_booking_outcomes, 0287). */
export type BookingOutcome = {
  appointment_status: string;
  tags: string[];
};

/**
 * Fold the appointment's real outcome into a booking.
 *
 * A booking request stays CONFIRMED when the SHOP cancels the appointment or
 * marks the client a no-show (stored as CANCELLED + the `no_show` tag), so on
 * its own it reads as a visit that happened. With the outcome applied it
 * becomes CANCELLED, and `no_show` says which kind, so every rule below
 * (upcoming, payable, payment due) treats it as closed.
 */
export function applyBookingOutcome<T extends { status: string }>(
  booking: T,
  outcome: BookingOutcome | undefined,
): T & { no_show: boolean } {
  if (!outcome || booking.status !== 'CONFIRMED' || outcome.appointment_status !== 'CANCELLED') {
    return { ...booking, no_show: false };
  }
  return { ...booking, status: 'CANCELLED', no_show: outcome.tags.includes('no_show') };
}

/**
 * A visit the SHOP put on the calendar (my_staff_appointments, 0299), read as
 * a booking. The server already says CONFIRMED (on the calendar, whatever
 * stage it is at) or CANCELLED; this adds which kind of cancelled, so a
 * no-show reads "No-show" exactly as it does on a booking the client made,
 * and the stage, so a walk-in that is already under way or finished stops
 * offering Reschedule, Cancel and "I'm here".
 */
export function staffAppointmentAsBooking<T extends { status: string }>(
  row: T,
  outcome: BookingOutcome,
): T & { no_show: boolean; stage?: VisitStage; walk_in?: boolean } {
  const stage: VisitStage | undefined =
    row.status !== 'CONFIRMED'
      ? undefined
      : outcome.appointment_status === 'COMPLETED'
        ? 'completed'
        : outcome.appointment_status === 'IN_PROGRESS'
          ? 'in_progress'
          : undefined;
  return {
    ...row,
    no_show: row.status === 'CANCELLED' && outcome.tags.includes('no_show'),
    ...(stage ? { stage } : {}),
    ...(outcome.tags.includes('walk_in') ? { walk_in: true } : {}),
  };
}

// Order of the My bookings list, by tab (Doug, 2026-12-16):
//   Upcoming  soonest first, so the next visit is at the top
//   Past      newest first
//   All       one list, latest date first
// So only Upcoming runs forwards in time.
export type BookingListTab = 'upcoming' | 'past' | 'all';

// The client can also pick the order in the Bookings filter; that choice then
// holds on every tab until they reset it.
export type BookingListOrder = 'soonest' | 'latest';

export function bookingListOrder(tab: BookingListTab, picked: BookingListOrder | null): BookingListOrder {
  return picked ?? (tab === 'upcoming' ? 'soonest' : 'latest');
}

export function sortBookingRows<T extends { at: number }>(
  rows: T[],
  tab: BookingListTab,
  picked: BookingListOrder | null = null,
): T[] {
  const soonest = bookingListOrder(tab, picked) === 'soonest';
  return [...rows].sort((a, b) => (soonest ? a.at - b.at : b.at - a.at));
}

// What a card's status chip says, which is what the Bookings filter picks by.
// EXPIRED only ever comes from a walk-in request nobody answered.
export type BookingListStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'NO_SHOW'
  | 'EXPIRED';

// A confirmed booking on a past day did happen, so it reads as Completed, and
// so does one the shop has marked completed. Earlier today is still Confirmed.
export function bookingListStatus(
  b: BookingLike & { no_show?: boolean },
  now: number,
): BookingListStatus {
  if (b.no_show) return 'NO_SHOW';
  if (
    b.status === 'CONFIRMED' &&
    (b.stage === 'completed' || bookingStartMs(b) < startOfDayMs(now))
  ) {
    return 'COMPLETED';
  }
  return b.status;
}

// A walk-in the shop accepted sits with the confirmed bookings in the filter.
export function walkInListStatus(
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED',
): BookingListStatus {
  return status === 'ACCEPTED' ? 'CONFIRMED' : status;
}

// Services are matched by name: the same service at two shops is one choice.
export function serviceFilterKey(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

// One choice in a filter section that is searched by typing (shops, services).
export type FilterOption = { id: string; label: string };

// Lower case, without accents: "peluqueria" finds "Peluquería".
function searchFold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// The choices whose name contains what was typed, names that START with it
// first; nothing typed = every choice, in the order given.
export function searchFilterOptions<T extends FilterOption>(options: T[], query: string): T[] {
  const q = searchFold(query);
  if (!q) return options;
  const starts: T[] = [];
  const contains: T[] = [];
  for (const o of options) {
    const label = searchFold(o.label);
    if (label.startsWith(q)) starts.push(o);
    else if (label.includes(q)) contains.push(o);
  }
  return [...starts, ...contains];
}

// The Bookings filter. Statuses are a fixed list and hold what is switched
// OFF (empty = every status). Shops and services grow with the client's
// history and hold what is PICKED (Doug, 12/29): nothing picked = all of
// them, one or more picked = only those.
export type BookingListFilter = {
  hiddenStatuses: ReadonlySet<BookingListStatus>;
  pickedShops: ReadonlySet<string>;
  pickedServices: ReadonlySet<string>;
};

export function filterBookingRows<
  T extends { status: BookingListStatus; shopId: string; serviceKey: string },
>(rows: T[], filter: BookingListFilter): T[] {
  return rows.filter(
    (r) =>
      !filter.hiddenStatuses.has(r.status) &&
      (filter.pickedShops.size === 0 || filter.pickedShops.has(r.shopId)) &&
      (filter.pickedServices.size === 0 || filter.pickedServices.has(r.serviceKey)),
  );
}

// How far to slide a sideways row so one item sits in its middle, without
// sliding past either end. Used by the booking form's row of steps.
export function centredRowOffset(
  itemX: number,
  itemWidth: number,
  viewportWidth: number,
  contentWidth: number,
): number {
  const max = Math.max(0, contentWidth - viewportWidth);
  return Math.min(max, Math.max(0, itemX + itemWidth / 2 - viewportWidth / 2));
}

// The services the filter offers. No business picked: every service in the
// client's bookings. One or more picked: only the services booked at those
// businesses (Doug, 12/29), so a client cannot pick a service the picked
// business never did for them and be left with an empty list.
export function serviceKeysAtShops<T extends { shopId: string; serviceKey: string }>(
  rows: T[],
  pickedShops: ReadonlySet<string>,
): Set<string> {
  const keys = new Set<string>();
  for (const r of rows) {
    if (pickedShops.size === 0 || pickedShops.has(r.shopId)) keys.add(r.serviceKey);
  }
  return keys;
}

// Picks that still name a choice. A pick whose last booking has gone would
// otherwise hide every booking with no chip left to remove.
export function livePicks(picked: ReadonlySet<string>, optionIds: Iterable<string>): Set<string> {
  const known = new Set(optionIds);
  return new Set([...picked].filter((id) => known.has(id)));
}

// "Upcoming" while still live (requested/confirmed) and on today-or-later.
// A visit known to be finished is history, even earlier the same day.
export function isBookingUpcoming(b: BookingLike, now: number): boolean {
  if (b.status !== 'PENDING' && b.status !== 'CONFIRMED') return false;
  if (b.stage === 'completed') return false;
  return bookingStartMs(b) >= startOfDayMs(now);
}

// Which side of the My bookings list a booking sits on: still ahead, or over.
// A live booking is ahead (isBookingUpcoming). So is one that was cancelled or
// declined while its day is still to come: it stays under Upcoming, labelled,
// until that day has passed. It used to jump to Past the moment it was
// cancelled, where a client looking at Upcoming took it for deleted (Doug,
// hand test R2.39). A no-show is over at once. What the client can still DO
// with a booking is isBookingUpcoming's question, not this one's.
export function isBookingAhead(b: BookingLike & { no_show?: boolean }, now: number): boolean {
  if (isBookingUpcoming(b, now)) return true;
  if (b.no_show) return false;
  if (b.status !== 'CANCELLED' && b.status !== 'DECLINED') return false;
  return bookingStartMs(b) >= startOfDayMs(now);
}

// A booking the client can pay for: confirmed, with an assigned provider +
// service (both required server-side), and not already fully paid.
export function isPayable(b: BookingLike): boolean {
  return b.status === 'CONFIRMED' && !b.paid && !!b.employee_id && !!b.service_id;
}

// Window around the appointment where we actively nudge for payment. `beforeMs`
// starts the window before the appointment; `afterMs` keeps it open afterward
// (covers "during" and "just finished").
export function isPaymentDue(
  b: BookingLike,
  now: number,
  beforeMs: number,
  afterMs: number,
): boolean {
  if (!isPayable(b)) return false;
  const start = bookingStartMs(b);
  return now >= start - beforeMs && now <= start + afterMs;
}

// What the client actually owes: service minus any applied deposit (never below
// zero) plus the tip.
export function paymentBalanceCents(
  priceCents: number,
  depositCents: number,
  tipCents: number,
): number {
  return Math.max(0, priceCents - depositCents) + tipCents;
}

// --- Service fee (build V4) -----------------------------------------------
//
// A shop can have the client pay a Service fee on a card payment. The amount
// is the SERVER's (the charge functions' quote); the app never works it out.
// No quote (still loading, the call failed, an older server) means no fee is
// shown, and then none is charged: the app only tells the server it shows the
// fee when it has a quote to show.

export type ServiceFeeQuote = {
  // What the card would be charged for the request that was quoted.
  amountCents: number;
  serviceFeeCents: number;
};

export function shownServiceFeeCents(quote: ServiceFeeQuote | null | undefined): number {
  const fee = quote?.serviceFeeCents;
  return typeof fee === 'number' && Number.isFinite(fee) && fee > 0 ? Math.round(fee) : 0;
}

// The total on the pay screen: the balance, the tip and the Service fee.
export function payTotalCents(
  priceCents: number,
  depositCents: number,
  tipCents: number,
  serviceFeeCents: number,
): number {
  return paymentBalanceCents(priceCents, depositCents, tipCents) + Math.max(0, serviceFeeCents);
}

// --- What a card payment charged after a deposit (build V4) ---------------
//
// A visit with a deposit is two sales: the deposit, and later the balance.
// The balance sale's gross_cents is the FULL price (the shop's ledger credits
// the whole service), and the server charges it less the deposits standing
// at that moment: the appointment's succeeded kind='deposit' sales
// (create-payment-intent). So "what I paid" for that sale is not
// gross + tip + fee; the deposit comes off first. The same rule here, so the
// Paid screen, the Payments list and the receipt say what the card was
// charged and the two receipts of one visit add up to what the client paid.
export type SaleForDeposit = {
  id: string;
  kind: string;
  status: string;
  appointment_id: string | null;
  gross_cents: number;
  created_at: string;
};

/** sale id → the deposit taken off that sale's price. Only a visit's own
 *  payment (kind 'sale') has one; deposits paid before it, still standing. */
export function depositAppliedBySale(rows: SaleForDeposit[]): Map<string, number> {
  const applied = new Map<string, number>();
  for (const sale of rows) {
    if (sale.kind !== 'sale' || !sale.appointment_id) continue;
    const paidAt = new Date(sale.created_at).getTime();
    const deposits = rows
      .filter(
        (d) =>
          d.kind === 'deposit' &&
          d.status === 'succeeded' &&
          d.appointment_id === sale.appointment_id &&
          new Date(d.created_at).getTime() < paidAt,
      )
      .reduce((sum, d) => sum + Math.max(0, d.gross_cents || 0), 0);
    const cents = Math.min(deposits, Math.max(0, sale.gross_cents || 0));
    if (cents > 0) applied.set(sale.id, cents);
  }
  return applied;
}

/** What the card was charged for one sale: the price less the deposit already
 *  paid, the tip, and the Service fee on top. */
export function saleChargedCents(
  sale: { gross_cents: number; tip_cents: number; service_fee_cents?: number | null },
  depositAppliedCents: number,
): number {
  return payTotalCents(
    sale.gross_cents || 0,
    Math.max(0, depositAppliedCents || 0),
    sale.tip_cents || 0,
    sale.service_fee_cents ?? 0,
  );
}

// --- Text messages (0174) -------------------------------------------------

// Normalise what a person types into a US/Canada mobile number in E.164 form,
// or null when it cannot be one. Accepts "(610) 718-7528", "610.718.7528",
// "1 610 718 7528", "+16107187528". Anything that is not exactly ten national
// digits (optionally preceded by 1) is refused rather than guessed — a wrong
// number here means texting a stranger.
export function toE164US(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    return digits.length === 11 && digits.startsWith('1') && /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)
      ? `+${digits}`
      : null;
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // NANP: area code and exchange cannot start with 0 or 1.
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `+1${digits}`;
}

// The fields of my_sms_status() the pure helpers below read. last_action /
// last_source arrived in 0193; older servers leave them undefined.
export type SmsStatusLike = {
  sms_on: boolean;
  is_current: boolean;
  consent_version: string | null;
  last_action?: 'opt_in' | 'opt_out' | null;
  last_source?: string | null;
};

/** True when the latest consent change was the person replying STOP to a text. */
export function smsStoppedByReply(status: SmsStatusLike | null | undefined): boolean {
  return !!status && status.last_action === 'opt_out' && status.last_source === 'keyword';
}

// What the confirm step shows about text messages:
//   'hidden'   — status not loaded yet (never block the booking on it), or the
//                person replied STOP to a text: don't ask again mid-booking;
//                they can reply START or use Settings.
//   'checkbox' — no current opt-in; offer the unticked box.
//   'already'  — opted in on the current wording; one informational line.
export type SmsConsentPrompt = 'hidden' | 'checkbox' | 'already';

export function smsConsentPrompt(
  status: SmsStatusLike | null | undefined,
  currentVersion: string,
): SmsConsentPrompt {
  if (status === undefined) return 'hidden';
  if (smsStoppedByReply(status)) return 'hidden';
  if (status && status.sms_on && status.is_current && status.consent_version === currentVersion) {
    return 'already';
  }
  return 'checkbox';
}

// --- A client's choices for one shop (0317) ---------------------------------
// One row per client and shop: whether that shop's booking updates and
// reminders reach them by text and by email, and whether the mirror photo
// question was put to them there. null = never chose.
export type ShopPrefLike = {
  sms: boolean | null;
  email: boolean | null;
  photos_asked_at?: string | null;
};

/** Whether the text box on the Confirm step starts ticked for this shop.
 *  Only a saved "on" at this shop shows as on, and only under a current
 *  app-wide opt-in: without one the box is the consent box itself, which the
 *  carrier rules want unticked. */
export function shopTextStartsOn(
  prompt: SmsConsentPrompt,
  pref: ShopPrefLike | null | undefined,
): boolean {
  return prompt === 'already' && pref?.sms === true;
}

/** What the Confirm step's status line says about texts for this shop. */
export type ShopTextState = 'on' | 'off' | 'hidden';

export function shopTextState(prompt: SmsConsentPrompt, ticked: boolean): ShopTextState {
  if (prompt === 'hidden') return 'hidden';
  return ticked ? 'on' : 'off';
}

/** Email about this shop's bookings is on until the client switches it off. */
export function shopEmailStartsOn(pref: ShopPrefLike | null | undefined): boolean {
  return pref?.email !== false;
}

/** Whether to put the mirror photo question after a booking at this shop.
 *  `consent` is the shop's row from my_photo_consents: there is one only when
 *  the shop takes photos and the client has a client record there. */
export function shopPhotosAsk(
  consent: { is_current: boolean; consent_version: string | null } | null | undefined,
  pref: ShopPrefLike | null | undefined,
  currentVersion: string,
): boolean {
  if (!consent) return false;
  if (consent.is_current && consent.consent_version === currentVersion) return false;
  return !pref?.photos_asked_at;
}

/** Which one-line state sits under the Text messages switch in Settings.
 *  The screen renders it as `inbox:sms.switch.<state>`. */
export type SmsSwitchState = 'on' | 'stopped' | 'termsChanged' | 'off';

export function smsSwitchState(status: SmsStatusLike | null | undefined): SmsSwitchState {
  if (status?.sms_on && status.is_current) return 'on';
  if (smsStoppedByReply(status)) return 'stopped';
  if (status?.consent_version && !status.is_current && status.sms_on) return 'termsChanged';
  return 'off';
}

// The English copy for each state — kept in step with locales/en/inbox.json
// sms.switch.* (the tests pin this wording).
const SMS_SWITCH_EN: Record<SmsSwitchState, string> = {
  on: 'On — reply STOP to any text to opt out',
  stopped: 'Off — you replied STOP to a text. Reply START or switch on to resume',
  termsChanged: 'Our text terms changed — turn on again to continue',
  off: 'Off',
};

/** English line for a state; screens use smsSwitchState + t(). */
export function smsSwitchDescription(status: SmsStatusLike | null | undefined): string {
  return SMS_SWITCH_EN[smsSwitchState(status)];
}

// -------------------------------------------------------------- entitlement
// Booking is a plan entitlement (0120 + 0180): a business without an entitling
// subscription cannot take NEW bookings, enforced by a BEFORE INSERT trigger on
// booking_requests / appointments / waitlist_entries. The client reads the same
// answer up front via business_booking_enabled (0126) so it can say so politely
// instead of walking someone into a request the server will refuse.
//
// Three outcomes, because "we don't know" is NOT the same as "yes":
//   'enabled'  — the server said yes, or the check is still in flight. Being
//                optimistic while loading is deliberate: the CTA must not
//                flicker, and the trigger is the real enforcement anyway.
//   'disabled' — the server said no. Show the "not taking bookings" copy.
//   'unknown'  — the check SETTLED without an answer (it errored). Previously
//                indistinguishable from loading, so a failed check read as
//                "bookable". Callers decide: browsing surfaces stay open (one
//                RPC hiccup must not hide a business), but the booking action
//                re-checks rather than silently promising a booking.
export type BookingEntitlement = 'enabled' | 'disabled' | 'unknown';

export function bookingEntitlement(q: {
  data: boolean | undefined;
  isPending: boolean;
  isError: boolean;
}): BookingEntitlement {
  if (q.data === true) return 'enabled';
  if (q.data === false) return 'disabled';
  return q.isPending ? 'enabled' : 'unknown';
}

// What a client is told when the server refuses on entitlement grounds. The
// trigger's own message ("Add a seat to start taking bookings.") is addressed to
// the salon owner; a client can neither act on it nor should read it.
// A translation key (this module stays i18n-free): render with tMessage().
export const BOOKING_UNAVAILABLE_MESSAGE = 'booking:errors.unavailable';

export type PostgrestErrorLike = {
  code?: string | null;
  message?: string | null;
  hint?: string | null;
  details?: string | null;
};

// 0327: the server refuses a booking, or a move, onto a time the client
// already holds (a visit or an unanswered request, at any shop). It marks the
// refusal with hint 'client_time_clash' and puts what is in the way in the
// details as JSON. Null for any other error.
export type OwnTimeClash = {
  kind: 'visit' | 'request';
  shop: string | null;
  service: string | null;
  startsAt: string | null;
};

export function ownTimeClash(err: PostgrestErrorLike | null | undefined): OwnTimeClash | null {
  if (!err || err.hint !== 'client_time_clash') return null;
  let d: Record<string, unknown> = {};
  try {
    const parsed: unknown = err.details ? JSON.parse(err.details) : null;
    if (parsed && typeof parsed === 'object') d = parsed as Record<string, unknown>;
  } catch {
    // The marker alone still says what happened; the names are extra.
  }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    kind: d.kind === 'request' ? 'request' : 'visit',
    shop: text(d.shop),
    service: text(d.service),
    startsAt: text(d.starts_at),
  };
}

// True only for 0120's entitlement rejection. P0001 alone is far too broad — it
// is the generic plpgsql RAISE code that every other booking guard uses too — so
// the message has to match as well, and an error carrying a different code is
// never ours.
export function isBookingEntitlementError(
  err: PostgrestErrorLike | null | undefined,
): boolean {
  if (!err) return false;
  const code = err.code ?? null;
  if (code !== null && code !== 'P0001') return false;
  const message = (err.message ?? '').toLowerCase();
  return message.includes('booking is not included') || message.includes('add a seat');
}

// Message for the booking Snackbar. Rewrites the entitlement rejection and
// NOTHING else — a slot that just got taken, a network drop or an RLS refusal
// keeps its own message rather than being disguised as "not taking bookings".
// The result may be a translation key — show it with tMessage().
export function bookingErrorMessage(
  err: PostgrestErrorLike | null | undefined,
  fallback: string,
): string {
  if (isBookingEntitlementError(err)) return BOOKING_UNAVAILABLE_MESSAGE;
  return err?.message || fallback;
}
