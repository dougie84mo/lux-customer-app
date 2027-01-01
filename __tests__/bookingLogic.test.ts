import {
  applyBookingOutcome,
  centredRowOffset,
  bookingStartMs,
  depositAmountCents,
  depositAppliesAtBooking,
  isAppointmentDayReached,
  isBookingAhead,
  isBookingUpcoming,
  isPayable,
  isPaymentDue,
  paymentBalanceCents,
  bookingListOrder,
  bookingListStatus,
  filterBookingRows,
  livePicks,
  ownTimeClash,
  searchFilterOptions,
  serviceFilterKey,
  serviceKeysAtShops,
  sortBookingRows,
  staffAppointmentAsBooking,
  walkInListStatus,
  startOfDayMs,
  type BookingLike,
  type DepositTiming,
} from '@/lib/bookingLogic';

// A confirmed, chargeable, unpaid booking at a fixed instant. Override per test.
const baseBooking = (over: Partial<BookingLike> = {}): BookingLike => ({
  status: 'CONFIRMED',
  paid: false,
  employee_id: 'emp-1',
  service_id: 'svc-1',
  confirmed_start: '2026-06-30T15:00:00.000Z',
  requested_start: '2026-06-30T15:00:00.000Z',
  ...over,
});

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('depositAmountCents', () => {
  it('returns null when there is no deposit policy', () => {
    expect(depositAmountCents(null, 50)).toBeNull();
    expect(depositAmountCents({ deposit_type: 'none' }, 50)).toBeNull();
    expect(depositAmountCents(undefined, 50)).toBeNull();
  });

  it('charges the full price for a full deposit', () => {
    expect(depositAmountCents({ deposit_type: 'full' }, 45)).toBe(4500);
  });

  it('charges a fixed dollar amount regardless of price', () => {
    expect(depositAmountCents({ deposit_type: 'fixed', deposit_value: 10 }, 45)).toBe(1000);
  });

  it('charges a percentage of the service price', () => {
    // 20% of $45 = $9.00
    expect(depositAmountCents({ deposit_type: 'percent', deposit_value: 20 }, 45)).toBe(900);
  });

  it('treats a missing price as zero', () => {
    expect(depositAmountCents({ deposit_type: 'full' }, undefined)).toBe(0);
  });
});

describe('depositAppliesAtBooking', () => {
  it('is true only for an at_request deposit', () => {
    expect(depositAppliesAtBooking({ deposit_type: 'fixed', deposit_timing: 'at_request' })).toBe(
      true,
    );
  });

  it('is false for a timing this app does not implement, or no deposit', () => {
    // 0122 narrowed the column to 'at_request'; older rows are still guarded.
    expect(
      depositAppliesAtBooking({
        deposit_type: 'fixed',
        deposit_timing: 'on_confirm' as unknown as DepositTiming,
      }),
    ).toBe(false);
    expect(depositAppliesAtBooking({ deposit_type: 'none', deposit_timing: 'at_request' })).toBe(
      false,
    );
    expect(depositAppliesAtBooking(null)).toBe(false);
  });
});

describe('isAppointmentDayReached', () => {
  // A 9:30 AM appointment on Dec 15, phone time.
  const start = new Date(2026, 11, 15, 9, 30).getTime();

  it('is false the evening before, even inside the 12-hour window', () => {
    expect(isAppointmentDayReached(start, new Date(2026, 11, 14, 22, 0).getTime())).toBe(false);
    expect(isAppointmentDayReached(start, new Date(2026, 11, 14, 23, 59, 59).getTime())).toBe(false);
  });

  it('is true from midnight of the appointment day', () => {
    expect(isAppointmentDayReached(start, new Date(2026, 11, 15, 0, 0).getTime())).toBe(true);
    expect(isAppointmentDayReached(start, new Date(2026, 11, 15, 9, 0).getTime())).toBe(true);
  });

  it('stays true after the day', () => {
    expect(isAppointmentDayReached(start, new Date(2026, 11, 16, 8, 0).getTime())).toBe(true);
  });
});

describe('bookingStartMs', () => {
  it('prefers the confirmed time over the requested time', () => {
    const ms = bookingStartMs({
      confirmed_start: '2026-06-30T15:00:00.000Z',
      requested_start: '2026-06-30T09:00:00.000Z',
    });
    expect(ms).toBe(Date.parse('2026-06-30T15:00:00.000Z'));
  });

  it('falls back to the requested time when unconfirmed', () => {
    const ms = bookingStartMs({
      confirmed_start: null,
      requested_start: '2026-06-30T09:00:00.000Z',
    });
    expect(ms).toBe(Date.parse('2026-06-30T09:00:00.000Z'));
  });
});

describe('startOfDayMs', () => {
  it('zeroes the time-of-day for the given instant', () => {
    const now = Date.parse('2026-06-30T15:30:45.123Z');
    const d = new Date(startOfDayMs(now));
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    expect(d.getSeconds()).toBe(0);
    expect(d.getMilliseconds()).toBe(0);
  });
});

describe('applyBookingOutcome', () => {
  it('leaves a booking alone when there is no outcome', () => {
    expect(applyBookingOutcome(baseBooking(), undefined)).toMatchObject({
      status: 'CONFIRMED',
      no_show: false,
    });
  });

  it('leaves a booking alone while the appointment is still on', () => {
    const out = applyBookingOutcome(baseBooking(), { appointment_status: 'COMPLETED', tags: [] });
    expect(out).toMatchObject({ status: 'CONFIRMED', no_show: false });
  });

  it('turns a shop-cancelled appointment into a cancelled booking', () => {
    const out = applyBookingOutcome(baseBooking(), { appointment_status: 'CANCELLED', tags: [] });
    expect(out).toMatchObject({ status: 'CANCELLED', no_show: false });
    expect(isPayable(out)).toBe(false);
  });

  it('marks a no-show', () => {
    const out = applyBookingOutcome(baseBooking(), {
      appointment_status: 'CANCELLED',
      tags: ['rescheduled', 'no_show'],
    });
    expect(out).toMatchObject({ status: 'CANCELLED', no_show: true });
  });

  it('does not touch a booking the client already cancelled', () => {
    const out = applyBookingOutcome(baseBooking({ status: 'CANCELLED' }), {
      appointment_status: 'CANCELLED',
      tags: ['no_show'],
    });
    expect(out.no_show).toBe(false);
  });
});

// Visits the shop put on the calendar (my_staff_appointments, 0299).
describe('staffAppointmentAsBooking', () => {
  // Today at a fixed local time, so "upcoming" is about the stage, not the day.
  const todayAt = (h: number) => {
    const d = new Date(2026, 5, 30, h, 0, 0, 0);
    return d.toISOString();
  };
  const NOW = new Date(2026, 5, 30, 18, 0, 0, 0).getTime();
  const visit = (over: Partial<BookingLike> = {}) =>
    baseBooking({ confirmed_start: todayAt(10), requested_start: todayAt(10), ...over });

  it('reads a no-show as a no-show', () => {
    const out = staffAppointmentAsBooking(visit({ status: 'CANCELLED' }), {
      appointment_status: 'CANCELLED',
      tags: ['walk_in', 'no_show'],
    });
    expect(out).toMatchObject({ status: 'CANCELLED', no_show: true, walk_in: true });
    expect(out.stage).toBeUndefined();
    expect(isBookingUpcoming(out, NOW)).toBe(false);
    expect(isPayable(out)).toBe(false);
  });

  it('reads a plain cancellation as cancelled, not a no-show', () => {
    const out = staffAppointmentAsBooking(visit({ status: 'CANCELLED' }), {
      appointment_status: 'CANCELLED',
      tags: [],
    });
    expect(out).toMatchObject({ status: 'CANCELLED', no_show: false });
  });

  it('keeps a visit that has not started upcoming, with no stage', () => {
    const out = staffAppointmentAsBooking(visit(), { appointment_status: 'CONFIRMED', tags: [] });
    expect(out.stage).toBeUndefined();
    expect(out.no_show).toBe(false);
    expect(out.walk_in).toBeUndefined();
    expect(isBookingUpcoming(out, NOW)).toBe(true);
  });

  it('marks a visit under way', () => {
    const out = staffAppointmentAsBooking(visit(), {
      appointment_status: 'IN_PROGRESS',
      tags: ['walk_in'],
    });
    expect(out.stage).toBe('in_progress');
    expect(isBookingUpcoming(out, NOW)).toBe(true);
  });

  it('moves a visit finished today to history, still payable', () => {
    const out = staffAppointmentAsBooking(visit(), {
      appointment_status: 'COMPLETED',
      tags: ['walk_in'],
    });
    expect(out.stage).toBe('completed');
    expect(isBookingUpcoming(out, NOW)).toBe(false);
    expect(isPayable(out)).toBe(true);
  });
});

describe('isBookingUpcoming', () => {
  const now = Date.parse('2026-06-30T12:00:00.000Z');

  it('is upcoming for a live booking later today', () => {
    expect(isBookingUpcoming(baseBooking({ confirmed_start: '2026-06-30T18:00:00.000Z' }), now)).toBe(
      true,
    );
  });

  it('stays upcoming for a live booking earlier the same day', () => {
    // Same calendar day, before "now" — still counts as today, not past.
    expect(
      isBookingUpcoming(baseBooking({ confirmed_start: '2026-06-30T06:00:00.000Z' }), now),
    ).toBe(true);
  });

  it('is not upcoming for a booking on a prior day', () => {
    expect(
      isBookingUpcoming(baseBooking({ confirmed_start: '2026-06-29T18:00:00.000Z' }), now),
    ).toBe(false);
  });

  it('is not upcoming when declined or cancelled', () => {
    expect(isBookingUpcoming(baseBooking({ status: 'DECLINED' }), now)).toBe(false);
    expect(isBookingUpcoming(baseBooking({ status: 'CANCELLED' }), now)).toBe(false);
  });
});

describe('isPayable', () => {
  it('is payable when confirmed, unpaid, with provider + service', () => {
    expect(isPayable(baseBooking())).toBe(true);
  });

  it('is not payable once paid', () => {
    expect(isPayable(baseBooking({ paid: true }))).toBe(false);
  });

  it('is not payable without an assigned provider or service', () => {
    expect(isPayable(baseBooking({ employee_id: null }))).toBe(false);
    expect(isPayable(baseBooking({ service_id: null }))).toBe(false);
  });

  it('is not payable while still pending', () => {
    expect(isPayable(baseBooking({ status: 'PENDING' }))).toBe(false);
  });
});

describe('isPaymentDue', () => {
  const start = Date.parse('2026-06-30T15:00:00.000Z');
  const before = 30 * MIN;
  const after = 8 * HOUR;

  it('is due inside the window (during the appointment)', () => {
    expect(isPaymentDue(baseBooking(), start + HOUR, before, after)).toBe(true);
  });

  it('is due from the leading edge (30 min before)', () => {
    expect(isPaymentDue(baseBooking(), start - before, before, after)).toBe(true);
  });

  it('is not due before the window opens', () => {
    expect(isPaymentDue(baseBooking(), start - before - MIN, before, after)).toBe(false);
  });

  it('is not due after the window closes', () => {
    expect(isPaymentDue(baseBooking(), start + after + MIN, before, after)).toBe(false);
  });

  it('is never due for an unpayable booking, even in-window', () => {
    expect(isPaymentDue(baseBooking({ paid: true }), start + HOUR, before, after)).toBe(false);
  });
});

describe('paymentBalanceCents', () => {
  it('is service plus tip when there is no deposit', () => {
    expect(paymentBalanceCents(4500, 0, 900)).toBe(5400);
  });

  it('subtracts an applied deposit from the service', () => {
    expect(paymentBalanceCents(4500, 1000, 0)).toBe(3500);
  });

  it('never goes below the tip when the deposit exceeds the service', () => {
    expect(paymentBalanceCents(4500, 6000, 500)).toBe(500);
  });

  it('is zero when a deposit fully covers the service and there is no tip', () => {
    expect(paymentBalanceCents(4500, 4500, 0)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Mirror photo consent prompt (0166/0168)
// ---------------------------------------------------------------------------
import { photoConsentPrompt } from '@/lib/bookingLogic';

describe('photoConsentPrompt', () => {
  const V = '2026-09-05';

  it('is hidden when the shop has not enabled capture', () => {
    expect(photoConsentPrompt(null, null, V)).toBe('hidden');
    expect(photoConsentPrompt({}, null, V)).toBe('hidden');
    expect(photoConsentPrompt({ photo_capture_enabled: false }, null, V)).toBe('hidden');
    // even an existing consent is irrelevant when the shop is off
    expect(
      photoConsentPrompt({ photo_capture_enabled: false }, { is_current: true, consent_version: V }, V),
    ).toBe('hidden');
  });

  it('offers the checkbox when capture is on and there is no consent', () => {
    expect(photoConsentPrompt({ photo_capture_enabled: true }, null, V)).toBe('checkbox');
    expect(photoConsentPrompt({ photo_capture_enabled: true }, undefined, V)).toBe('checkbox');
  });

  it('re-asks when the existing consent is on an older wording version', () => {
    expect(
      photoConsentPrompt({ photo_capture_enabled: true }, { is_current: false, consent_version: '2026-01-01' }, V),
    ).toBe('checkbox');
    // server says current but the app constant moved on — trust the app's version
    expect(
      photoConsentPrompt({ photo_capture_enabled: true }, { is_current: true, consent_version: '2026-01-01' }, V),
    ).toBe('checkbox');
  });

  it('shows the informational line when the client already agreed on the current version', () => {
    expect(
      photoConsentPrompt({ photo_capture_enabled: true }, { is_current: true, consent_version: V }, V),
    ).toBe('already');
  });
});

import { smsConsentPrompt, smsStoppedByReply, smsSwitchDescription, toE164US } from '@/lib/bookingLogic';

describe('toE164US', () => {
  it('normalises the common ways a US number is typed', () => {
    expect(toE164US('(610) 718-7528')).toBe('+16107187528');
    expect(toE164US('610.718.7528')).toBe('+16107187528');
    expect(toE164US('1 610 718 7528')).toBe('+16107187528');
    expect(toE164US('+1 610-718-7528')).toBe('+16107187528');
    expect(toE164US('  6107187528  ')).toBe('+16107187528');
  });

  it('refuses anything that is not a ten-digit NANP number', () => {
    expect(toE164US('')).toBeNull();
    expect(toE164US(null)).toBeNull();
    expect(toE164US('718-7528')).toBeNull();
    expect(toE164US('0610718752')).toBeNull(); // area code starting with 0
    expect(toE164US('610 018 7528')).toBeNull(); // exchange starting with 0
    expect(toE164US('+44 20 7946 0958')).toBeNull(); // not +1
    expect(toE164US('61071875289')).toBeNull(); // 11 digits not starting with 1
  });
});

describe('smsConsentPrompt', () => {
  const V = '2026-09-06';
  it('hides while the status is still loading', () => {
    expect(smsConsentPrompt(undefined, V)).toBe('hidden');
  });
  it('offers the checkbox when there is no current opt-in', () => {
    expect(smsConsentPrompt(null, V)).toBe('checkbox');
    expect(smsConsentPrompt({ sms_on: false, is_current: false, consent_version: null }, V)).toBe('checkbox');
    // opted in once but switched off since
    expect(smsConsentPrompt({ sms_on: false, is_current: true, consent_version: V }, V)).toBe('checkbox');
    // wording moved on since they agreed
    expect(smsConsentPrompt({ sms_on: true, is_current: false, consent_version: '2026-01-01' }, V)).toBe('checkbox');
    expect(smsConsentPrompt({ sms_on: true, is_current: true, consent_version: '2026-01-01' }, V)).toBe('checkbox');
  });
  it('shows the informational line when already opted in on the current wording', () => {
    expect(smsConsentPrompt({ sms_on: true, is_current: true, consent_version: V }, V)).toBe('already');
  });
});

describe('SMS status after a STOP reply (0193)', () => {
  const V = '2026-09-06';
  const stopped = {
    sms_on: false,
    is_current: false,
    consent_version: null,
    last_action: 'opt_out' as const,
    last_source: 'keyword',
  };
  it('recognises a STOP reply, and only a STOP reply', () => {
    expect(smsStoppedByReply(stopped)).toBe(true);
    expect(smsStoppedByReply({ ...stopped, last_source: 'settings' })).toBe(false);
    expect(smsStoppedByReply({ ...stopped, last_action: 'opt_in' })).toBe(false);
    expect(smsStoppedByReply({ sms_on: false, is_current: false, consent_version: null })).toBe(false);
    expect(smsStoppedByReply(null)).toBe(false);
  });
  it('does not re-offer the booking checkbox to someone who replied STOP', () => {
    expect(smsConsentPrompt(stopped, V)).toBe('hidden');
    expect(smsConsentPrompt({ ...stopped, last_source: 'settings' }, V)).toBe('checkbox');
  });
  it('explains the switch state', () => {
    expect(smsSwitchDescription(stopped)).toMatch(/replied STOP/);
    expect(smsSwitchDescription({ ...stopped, last_source: 'settings' })).toBe('Off');
    expect(smsSwitchDescription({ sms_on: true, is_current: true, consent_version: V })).toMatch(/^On/);
    expect(
      smsSwitchDescription({ sms_on: true, is_current: false, consent_version: '2026-01-01' }),
    ).toMatch(/terms changed/);
    expect(smsSwitchDescription(undefined)).toBe('Off');
  });
});

import {
  BOOKING_UNAVAILABLE_MESSAGE,
  bookingEntitlement,
  bookingErrorMessage,
  isBookingEntitlementError,
} from '@/lib/bookingLogic';

// 0120's owner-facing trigger message, verbatim, as PostgREST hands it back.
const entitlementError = {
  code: 'P0001',
  message:
    "Booking is not included in this business's plan. Add a seat to start taking bookings.",
};

describe('bookingEntitlement', () => {
  it('reports what the server actually answered', () => {
    expect(bookingEntitlement({ data: true, isPending: false, isError: false })).toBe('enabled');
    expect(bookingEntitlement({ data: false, isPending: false, isError: false })).toBe('disabled');
  });

  it('stays optimistic while the check is genuinely in flight (no CTA flicker)', () => {
    expect(bookingEntitlement({ data: undefined, isPending: true, isError: false })).toBe('enabled');
  });

  it('does NOT read a failed check as bookable — that is the bug', () => {
    // Same `data === undefined` as loading, but settled in error. Before the
    // fix this collapsed into "bookable" and walked the client into a booking
    // the server was always going to refuse.
    expect(bookingEntitlement({ data: undefined, isPending: false, isError: true })).toBe('unknown');
    // A retry that errors again still counts as unknown, not enabled.
    expect(bookingEntitlement({ data: undefined, isPending: false, isError: true })).not.toBe(
      'enabled',
    );
  });

  it('treats a settled query with no answer as unknown too', () => {
    expect(bookingEntitlement({ data: undefined, isPending: false, isError: false })).toBe('unknown');
  });
});

describe('isBookingEntitlementError', () => {
  it('recognises 0120 raising from the BEFORE INSERT trigger', () => {
    expect(isBookingEntitlementError(entitlementError)).toBe(true);
  });

  it('does not claim unrelated failures', () => {
    expect(isBookingEntitlementError(null)).toBe(false);
    expect(isBookingEntitlementError(undefined)).toBe(false);
    expect(isBookingEntitlementError({ code: 'P0001', message: 'That time is no longer available.' })).toBe(
      false,
    );
    expect(isBookingEntitlementError({ code: '23505', message: 'duplicate key value' })).toBe(false);
    expect(isBookingEntitlementError({ message: 'Network request failed' })).toBe(false);
  });
});

describe('bookingErrorMessage', () => {
  const FALLBACK = 'Could not send your request';

  it('never shows a client the copy written for salon owners', () => {
    const shown = bookingErrorMessage(entitlementError, FALLBACK);
    expect(shown).toBe(BOOKING_UNAVAILABLE_MESSAGE);
    expect(shown).not.toMatch(/seat/i);
    expect(shown).not.toMatch(/plan/i);
  });

  it('passes every other error through with its own message', () => {
    expect(bookingErrorMessage({ code: 'P0001', message: 'That time is no longer available.' }, FALLBACK)).toBe(
      'That time is no longer available.',
    );
    expect(bookingErrorMessage({ message: 'Network request failed' }, FALLBACK)).toBe(
      'Network request failed',
    );
  });

  it('falls back when the error carries no message', () => {
    expect(bookingErrorMessage(null, FALLBACK)).toBe(FALLBACK);
    expect(bookingErrorMessage({ code: '42501', message: '' }, FALLBACK)).toBe(FALLBACK);
  });
});

describe('sortBookingRows', () => {
  const row = (key: string, at: number) => ({ key, at });
  const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

  it('lists the Upcoming tab soonest first', () => {
    const rows = [row('fri', 300), row('wed', 100), row('thu', 200)];
    expect(keys(sortBookingRows(rows, 'upcoming'))).toEqual(['wed', 'thu', 'fri']);
  });

  it('lists the Past tab newest first', () => {
    const rows = [row('old', 10), row('recent', 90), row('mid', 50)];
    expect(keys(sortBookingRows(rows, 'past'))).toEqual(['recent', 'mid', 'old']);
  });

  it('lists the All tab as one list, latest date first', () => {
    // A visit still to come and visits that are over, mixed: date order only.
    const rows = [row('lastWeek', 50), row('nextFri', 300), row('lastMonth', 10), row('tomorrow', 100)];
    expect(keys(sortBookingRows(rows, 'all'))).toEqual(['nextFri', 'tomorrow', 'lastWeek', 'lastMonth']);
  });

  it('does not change the array it was given', () => {
    const rows = [row('b', 200), row('a', 100)];
    sortBookingRows(rows, 'upcoming');
    expect(keys(rows)).toEqual(['b', 'a']);
  });

  it('follows the order the client picked, on any tab', () => {
    const rows = [row('fri', 300), row('wed', 100), row('thu', 200)];
    expect(keys(sortBookingRows(rows, 'upcoming', 'latest'))).toEqual(['fri', 'thu', 'wed']);
    expect(keys(sortBookingRows(rows, 'past', 'soonest'))).toEqual(['wed', 'thu', 'fri']);
    expect(keys(sortBookingRows(rows, 'all', 'soonest'))).toEqual(['wed', 'thu', 'fri']);
  });
});

describe('bookingListOrder', () => {
  it('is soonest first on Upcoming and latest first elsewhere until the client picks', () => {
    expect(bookingListOrder('upcoming', null)).toBe('soonest');
    expect(bookingListOrder('past', null)).toBe('latest');
    expect(bookingListOrder('all', null)).toBe('latest');
  });

  it('keeps the picked order on every tab', () => {
    expect(bookingListOrder('upcoming', 'latest')).toBe('latest');
    expect(bookingListOrder('past', 'soonest')).toBe('soonest');
  });
});

describe('bookingListStatus', () => {
  const now = new Date(2026, 5, 30, 12, 0).getTime();
  const laterToday = new Date(2026, 5, 30, 17, 0).toISOString();
  const earlierToday = new Date(2026, 5, 30, 9, 0).toISOString();
  const yesterday = new Date(2026, 5, 29, 15, 0).toISOString();

  it('reads a live booking by its own status', () => {
    expect(bookingListStatus(baseBooking({ status: 'PENDING', confirmed_start: null, requested_start: laterToday }), now)).toBe('PENDING');
    expect(bookingListStatus(baseBooking({ confirmed_start: laterToday }), now)).toBe('CONFIRMED');
  });

  it('keeps a confirmed booking earlier today as Confirmed', () => {
    expect(bookingListStatus(baseBooking({ confirmed_start: earlierToday }), now)).toBe('CONFIRMED');
  });

  it('reads a confirmed booking on a past day as Completed', () => {
    expect(bookingListStatus(baseBooking({ confirmed_start: yesterday }), now)).toBe('COMPLETED');
  });

  it('reads a visit the shop finished today as Completed', () => {
    expect(bookingListStatus(baseBooking({ confirmed_start: earlierToday, stage: 'completed' }), now)).toBe('COMPLETED');
  });

  it('reads a no-show as No-show, not Cancelled', () => {
    expect(bookingListStatus({ ...baseBooking({ status: 'CANCELLED', confirmed_start: yesterday }), no_show: true }, now)).toBe('NO_SHOW');
  });

  it('reads declined and cancelled as they are', () => {
    expect(bookingListStatus(baseBooking({ status: 'DECLINED', confirmed_start: yesterday }), now)).toBe('DECLINED');
    expect(bookingListStatus(baseBooking({ status: 'CANCELLED', confirmed_start: laterToday }), now)).toBe('CANCELLED');
  });
});

describe('walkInListStatus', () => {
  it('puts an accepted walk-in with Confirmed and leaves the rest as they are', () => {
    expect(walkInListStatus('ACCEPTED')).toBe('CONFIRMED');
    expect(walkInListStatus('PENDING')).toBe('PENDING');
    expect(walkInListStatus('DECLINED')).toBe('DECLINED');
    expect(walkInListStatus('CANCELLED')).toBe('CANCELLED');
    expect(walkInListStatus('EXPIRED')).toBe('EXPIRED');
  });
});

describe('serviceFilterKey', () => {
  it('treats the same service name as one choice whatever its case or spacing', () => {
    expect(serviceFilterKey(' Haircut ')).toBe('haircut');
    expect(serviceFilterKey('HAIRCUT')).toBe('haircut');
  });

  it('gives one key to a booking with no service', () => {
    expect(serviceFilterKey(null)).toBe('');
    expect(serviceFilterKey(undefined)).toBe('');
  });
});

describe('searchFilterOptions', () => {
  const options = [
    { id: '1', label: 'Barber Kings' },
    { id: '2', label: 'Lord is JC' },
    { id: '3', label: 'Peluquería Sol' },
    { id: '4', label: 'The Barber Shop' },
  ];
  const ids = (list: { id: string }[]) => list.map((o) => o.id);

  it('gives every choice, in the order given, when nothing is typed', () => {
    expect(ids(searchFilterOptions(options, ''))).toEqual(['1', '2', '3', '4']);
    expect(ids(searchFilterOptions(options, '   '))).toEqual(['1', '2', '3', '4']);
  });

  it('finds a name whatever its case, and puts names that start with it first', () => {
    expect(ids(searchFilterOptions(options, 'BARBER'))).toEqual(['1', '4']);
    expect(ids(searchFilterOptions(options, 'is'))).toEqual(['2']);
  });

  it('ignores accents on either side', () => {
    expect(ids(searchFilterOptions(options, 'peluqueria'))).toEqual(['3']);
    expect(ids(searchFilterOptions(options, 'PELUQUERÍA'))).toEqual(['3']);
  });

  it('gives nothing when no name matches', () => {
    expect(searchFilterOptions(options, 'zzz')).toEqual([]);
  });
});

describe('filterBookingRows', () => {
  const rows = [
    { key: 'a', status: 'CONFIRMED' as const, shopId: 'shop-1', serviceKey: 'haircut' },
    { key: 'b', status: 'CANCELLED' as const, shopId: 'shop-1', serviceKey: 'beard trim' },
    { key: 'c', status: 'COMPLETED' as const, shopId: 'shop-2', serviceKey: 'haircut' },
  ];
  const keys = (list: { key: string }[]) => list.map((r) => r.key);
  const none = {
    hiddenStatuses: new Set<never>(),
    pickedShops: new Set<string>(),
    pickedServices: new Set<string>(),
  };

  it('shows everything when no status is off and nothing is picked', () => {
    expect(keys(filterBookingRows(rows, none))).toEqual(['a', 'b', 'c']);
  });

  it('hides a status that is switched off', () => {
    expect(
      keys(filterBookingRows(rows, { ...none, hiddenStatuses: new Set(['CANCELLED'] as const) })),
    ).toEqual(['a', 'c']);
  });

  it('shows only the business that is picked', () => {
    expect(keys(filterBookingRows(rows, { ...none, pickedShops: new Set(['shop-1']) }))).toEqual(['a', 'b']);
  });

  it('shows every picked business when more than one is picked', () => {
    expect(
      keys(filterBookingRows(rows, { ...none, pickedShops: new Set(['shop-1', 'shop-2']) })),
    ).toEqual(['a', 'b', 'c']);
  });

  it('shows only the service that is picked', () => {
    expect(keys(filterBookingRows(rows, { ...none, pickedServices: new Set(['haircut']) }))).toEqual(['a', 'c']);
  });

  it('applies the three together', () => {
    expect(
      keys(
        filterBookingRows(rows, {
          hiddenStatuses: new Set(['COMPLETED'] as const),
          pickedShops: new Set(['shop-1']),
          pickedServices: new Set(['haircut']),
        }),
      ),
    ).toEqual(['a']);
  });
});

describe('ownTimeClash', () => {
  const refusal = {
    code: 'P0001',
    message: 'You already have Haircut at Lord is JC at that time. Pick another time, or cancel or move that one first.',
    hint: 'client_time_clash',
    details: '{"kind": "request", "shop": "Lord is JC", "service": "Haircut", "starts_at": "2026-12-31T14:00:00+00:00"}',
  };

  it('reads what is in the way from the server refusal', () => {
    expect(ownTimeClash(refusal)).toEqual({
      kind: 'request',
      shop: 'Lord is JC',
      service: 'Haircut',
      startsAt: '2026-12-31T14:00:00+00:00',
    });
  });

  it('is null for any other refusal', () => {
    expect(ownTimeClash({ code: 'P0001', message: 'That time is no longer free. Please pick another.' })).toBeNull();
    expect(ownTimeClash(null)).toBeNull();
  });

  it('still knows the refusal when the details cannot be read', () => {
    expect(ownTimeClash({ hint: 'client_time_clash', details: 'not json' })).toEqual({
      kind: 'visit',
      shop: null,
      service: null,
      startsAt: null,
    });
  });
});

describe('centredRowOffset', () => {
  // A 360-wide screen and a 520-wide row of five steps.
  it('stays at the start for the first step', () => {
    expect(centredRowOffset(12, 96, 360, 520)).toBe(0);
  });

  it('puts a middle step in the middle of the screen', () => {
    expect(centredRowOffset(220, 80, 360, 520)).toBe(80);
  });

  it('stops at the end of the row for the last step', () => {
    expect(centredRowOffset(430, 78, 360, 520)).toBe(160);
  });

  it('does not slide a row that already fits', () => {
    expect(centredRowOffset(300, 80, 800, 520)).toBe(0);
  });
});

describe('serviceKeysAtShops', () => {
  const rows = [
    { shopId: 'shop-1', serviceKey: 'haircut' },
    { shopId: 'shop-1', serviceKey: 'beard trim' },
    { shopId: 'shop-2', serviceKey: 'haircut' },
    { shopId: 'shop-3', serviceKey: 'manicure' },
  ];
  const sorted = (keys: Set<string>) => [...keys].sort();

  it('offers every service when no business is picked', () => {
    expect(sorted(serviceKeysAtShops(rows, new Set()))).toEqual(['beard trim', 'haircut', 'manicure']);
  });

  it('offers only the services booked at the picked business', () => {
    expect(sorted(serviceKeysAtShops(rows, new Set(['shop-3'])))).toEqual(['manicure']);
    expect(sorted(serviceKeysAtShops(rows, new Set(['shop-1'])))).toEqual(['beard trim', 'haircut']);
  });

  it('offers the services of every picked business when more than one is picked', () => {
    expect(sorted(serviceKeysAtShops(rows, new Set(['shop-2', 'shop-3'])))).toEqual(['haircut', 'manicure']);
  });

  it('with livePicks, drops a picked service the picked business does not have', () => {
    const offered = serviceKeysAtShops(rows, new Set(['shop-3']));
    expect([...livePicks(new Set(['haircut', 'manicure']), offered)]).toEqual(['manicure']);
  });
});

describe('livePicks', () => {
  it('keeps the picks that still name a choice', () => {
    expect([...livePicks(new Set(['shop-1', 'shop-9']), ['shop-1', 'shop-2'])]).toEqual(['shop-1']);
  });

  it('is empty, which shows everything, when no pick names a choice any more', () => {
    expect(livePicks(new Set(['shop-9']), ['shop-1']).size).toBe(0);
  });
});

describe('isBookingAhead', () => {
  const now = Date.parse('2026-06-30T12:00:00.000Z');
  const later = '2026-07-02T15:00:00.000Z';
  const earlier = '2026-06-28T15:00:00.000Z';

  it('is ahead for a live booking today or later', () => {
    expect(isBookingAhead(baseBooking({ confirmed_start: later }), now)).toBe(true);
  });

  it('keeps a cancelled booking ahead while its day is still to come', () => {
    const b = baseBooking({ status: 'CANCELLED', confirmed_start: later });
    expect(isBookingAhead(b, now)).toBe(true);
    // ...but it is not live: nothing can be done with it, and it is not counted.
    expect(isBookingUpcoming(b, now)).toBe(false);
  });

  it('keeps a declined request ahead while its day is still to come', () => {
    const b = baseBooking({ status: 'DECLINED', confirmed_start: null, requested_start: later });
    expect(isBookingAhead(b, now)).toBe(true);
  });

  it('is history for a cancelled booking whose day has passed', () => {
    expect(isBookingAhead(baseBooking({ status: 'CANCELLED', confirmed_start: earlier }), now)).toBe(false);
  });

  it('is history for a no-show at once, even the same day', () => {
    const b = { ...baseBooking({ status: 'CANCELLED', confirmed_start: '2026-06-30T15:00:00.000Z' }), no_show: true };
    expect(isBookingAhead(b, now)).toBe(false);
  });

  it('is history for a finished visit and for a live booking on a past day', () => {
    expect(isBookingAhead(baseBooking({ stage: 'completed' }), now)).toBe(false);
    expect(isBookingAhead(baseBooking({ confirmed_start: earlier }), now)).toBe(false);
  });
});

// --- A client's choices for one shop (0317) ---------------------------------
import { shopEmailStartsOn, shopPhotosAsk, shopTextState, shopTextStartsOn } from '@/lib/bookingLogic';

describe('shopTextStartsOn', () => {
  it('is on only for a saved "on" at this shop under a current app-wide opt-in', () => {
    expect(shopTextStartsOn('already', { sms: true, email: null })).toBe(true);
  });
  it('is off for a shop the client never chose for, even with texts on app-wide', () => {
    expect(shopTextStartsOn('already', null)).toBe(false);
    expect(shopTextStartsOn('already', undefined)).toBe(false);
    expect(shopTextStartsOn('already', { sms: null, email: true })).toBe(false);
    expect(shopTextStartsOn('already', { sms: false, email: true })).toBe(false);
  });
  it('is never pre-ticked while there is no current app-wide opt-in', () => {
    // The box is then the consent box itself: the carrier rule is unticked.
    expect(shopTextStartsOn('checkbox', { sms: true, email: null })).toBe(false);
    expect(shopTextStartsOn('hidden', { sms: true, email: null })).toBe(false);
  });
});

describe('shopTextState', () => {
  it('follows the box when the text choice is offered', () => {
    expect(shopTextState('already', true)).toBe('on');
    expect(shopTextState('already', false)).toBe('off');
    expect(shopTextState('checkbox', true)).toBe('on');
    expect(shopTextState('checkbox', false)).toBe('off');
  });
  it('is hidden when the choice is not offered (not loaded, or replied STOP)', () => {
    expect(shopTextState('hidden', false)).toBe('hidden');
    expect(shopTextState('hidden', true)).toBe('hidden');
  });
});

describe('shopEmailStartsOn', () => {
  it('is on until the client switches this shop off', () => {
    expect(shopEmailStartsOn(null)).toBe(true);
    expect(shopEmailStartsOn(undefined)).toBe(true);
    expect(shopEmailStartsOn({ sms: null, email: null })).toBe(true);
    expect(shopEmailStartsOn({ sms: false, email: true })).toBe(true);
    expect(shopEmailStartsOn({ sms: true, email: false })).toBe(false);
  });
});

describe('shopPhotosAsk', () => {
  const V = '2026-09-05';
  const none = { is_current: false, consent_version: null };
  it('asks once: capture on, a client record, no consent, never asked', () => {
    expect(shopPhotosAsk(none, null, V)).toBe(true);
    expect(shopPhotosAsk(none, { sms: true, email: null, photos_asked_at: null }, V)).toBe(true);
  });
  it('does not ask where the shop takes no photos or there is no client record yet', () => {
    // my_photo_consents has no row for such a shop.
    expect(shopPhotosAsk(undefined, null, V)).toBe(false);
    expect(shopPhotosAsk(null, null, V)).toBe(false);
  });
  it('does not ask a client who already agreed on the current wording', () => {
    expect(shopPhotosAsk({ is_current: true, consent_version: V }, null, V)).toBe(false);
  });
  it('asks again when the consent is on an old wording and nobody has asked', () => {
    expect(shopPhotosAsk({ is_current: true, consent_version: '2026-01-01' }, null, V)).toBe(true);
  });
  it('does not ask twice at the same shop', () => {
    expect(
      shopPhotosAsk(none, { sms: null, email: null, photos_asked_at: '2026-12-29T15:00:00Z' }, V),
    ).toBe(false);
  });
});

describe('Service fee on the pay screen (build V4)', () => {
  const { shownServiceFeeCents, payTotalCents } = require('../lib/bookingLogic');

  it('shows the fee the server quoted', () => {
    expect(shownServiceFeeCents({ amountCents: 3669, serviceFeeCents: 169 })).toBe(169);
  });

  it('shows no fee without a quote, or with a zero or broken one', () => {
    expect(shownServiceFeeCents(null)).toBe(0);
    expect(shownServiceFeeCents(undefined)).toBe(0);
    expect(shownServiceFeeCents({ amountCents: 3500, serviceFeeCents: 0 })).toBe(0);
    expect(shownServiceFeeCents({ amountCents: 3500, serviceFeeCents: -5 })).toBe(0);
    expect(shownServiceFeeCents({ amountCents: 3500, serviceFeeCents: Number.NaN })).toBe(0);
  });

  it('adds the fee to the balance and the tip', () => {
    expect(payTotalCents(3500, 0, 0, 169)).toBe(3669);
    expect(payTotalCents(3500, 0, 700, 169)).toBe(4369);
    // A $10 deposit was paid: the balance is $25 and the fee is the quote for it.
    expect(payTotalCents(3500, 1000, 0, 135)).toBe(2635);
    expect(payTotalCents(3500, 0, 0, 0)).toBe(3500);
  });

  it('a tip after a full prepay carries no fee, so the total is the tip', () => {
    expect(payTotalCents(3500, 3500, 500, 0)).toBe(500);
  });
});

describe('What a payment charged after a deposit (build V4)', () => {
  const { depositAppliedBySale, saleChargedCents } = require('../lib/bookingLogic');
  const row = (over: Record<string, unknown>) => ({
    id: 'x',
    kind: 'sale',
    status: 'succeeded',
    appointment_id: 'appt-1',
    gross_cents: 4500,
    created_at: '2027-01-01T21:31:08Z',
    ...over,
  });
  const deposit = row({ id: 'dep', kind: 'deposit', gross_cents: 1000, created_at: '2027-01-01T21:27:33Z' });
  const balance = row({ id: 'bal' });

  it('takes the deposit off the balance sale: $45.00 + $1.69 fee, $10.00 deposit, charged $36.69', () => {
    const applied = depositAppliedBySale([balance, deposit]);
    expect(applied.get('bal')).toBe(1000);
    expect(applied.has('dep')).toBe(false);
    expect(saleChargedCents({ gross_cents: 4500, tip_cents: 0, service_fee_cents: 169 }, 1000)).toBe(3669);
  });

  it('a sale with no deposit is the price, the tip and the fee', () => {
    expect(depositAppliedBySale([balance]).size).toBe(0);
    expect(saleChargedCents({ gross_cents: 4500, tip_cents: 500, service_fee_cents: 203 }, 0)).toBe(5203);
    expect(saleChargedCents({ gross_cents: 4500, tip_cents: 0 }, 0)).toBe(4500);
  });

  it('leaves out a deposit that was refunded, is for another visit, or came later', () => {
    expect(depositAppliedBySale([balance, { ...deposit, status: 'refunded' }]).size).toBe(0);
    expect(depositAppliedBySale([balance, { ...deposit, appointment_id: 'appt-2' }]).size).toBe(0);
    expect(depositAppliedBySale([balance, { ...deposit, created_at: '2027-01-01T22:00:00Z' }]).size).toBe(0);
    expect(depositAppliedBySale([{ ...balance, appointment_id: null }, { ...deposit, appointment_id: null }]).size).toBe(0);
  });

  it('adds up several deposits and never takes off more than the price', () => {
    const second = { ...deposit, id: 'dep2', gross_cents: 500, created_at: '2027-01-01T21:28:00Z' };
    expect(depositAppliedBySale([balance, deposit, second]).get('bal')).toBe(1500);
    expect(depositAppliedBySale([balance, { ...deposit, gross_cents: 9000 }]).get('bal')).toBe(4500);
  });

  it('only a visit payment has a deposit taken off, not a fee or another deposit', () => {
    const fee = row({ id: 'fee', kind: 'no_show_fee' });
    expect(depositAppliedBySale([fee, deposit]).size).toBe(0);
  });
});
