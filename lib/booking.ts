import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { PHOTO_CONSENT_VERSION } from './photoConsent';
import {
  applyBookingOutcome,
  staffAppointmentAsBooking,
  type BookingOutcome,
  type VisitStage,
} from './bookingLogic';
import type { DepositTiming, DepositType } from './bookingLogic';

// Pure deposit math lives in ./bookingLogic (unit-tested); re-export so existing
// importers of these from '@/lib/booking' keep working.
export { depositAmountCents, depositAppliesAtBooking } from './bookingLogic';
export type { DepositTiming, DepositType } from './bookingLogic';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type BookableBusiness = {
  id: string;
  name: string;
  type: string;
  logo_url: string | null;
  description: string | null;
  // Set only when the search is given device coords (migration 0046). km.
  distance_km?: number | null;
};

export type BookingLocation = {
  id: string;
  name: string;
  // Address + coords exposed by business_locations_public (migration 0046).
  // Older callers only read id/name; these are additive.
  street?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  phone_number?: string | null;
  timezone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export type BookingService = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  duration: number;
  category: string | null;
};

export type BookingPolicy = {
  cancellation_window_hours: number | null;
  no_show_fee: number;
  late_cancel_fee: number;
  cancellation_policy: string | null;
  // Deposit policy — present once business_booking_policy_public is extended to
  // return these columns. Undefined (→ treated as no deposit) until then, so the
  // booking flow is unchanged on businesses/builds where the RPC hasn't shipped.
  deposit_type?: DepositType;
  deposit_value?: number; // fixed → dollars; percent → percent of service price
  deposit_required?: boolean;
  deposit_timing?: DepositTiming;
  // 0128. What happens to the deposit if the client doesn't turn up. Before this
  // the shop kept it by omission — nothing refunded it and nothing said so. Shown
  // on the deposit screen so the rule is visible BEFORE paying, not after.
  deposit_forfeit_on_cancel?: boolean;
  deposit_forfeit_on_no_show?: boolean;
  // 0166. True when the shop's owner has accepted LUX's mirror-photo terms and
  // switched capture on. Only then does the confirm step offer the consent
  // checkbox; a shop with this off can never photograph a client.
  photo_capture_enabled?: boolean;
};

export type BookingRequestStatus = 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED';

export type MyBookingRequest = {
  /** The client did not turn up (appointment tagged `no_show`, 0286). Set by
   *  useMyBookingRequests; the booking's status reads CANCELLED alongside it. */
  no_show?: boolean;
  /** Set only on a visit the SHOP put on the calendar (walk-in, scheduled by
   *  staff, repeating): there is no booking request behind it, so `id` is the
   *  appointment's own id and equals this. Cancel, reschedule and "I'm here"
   *  take that id as they take a request id (0299). */
  appointment_id?: string;
  /** Known only for those visits: already started, or finished. */
  stage?: VisitStage;
  /** Those visits only: it was a walk-in (the card keeps its Walk-in label). */
  walk_in?: boolean;
  id: string;
  business_id: string;
  business_name: string;
  service_id: string | null;
  service_name: string | null;
  location_id: string | null;
  location_name: string | null;
  // Effective provider: the confirmed appointment's employee, else the client's
  // preferred provider, else null ("any available"). Drives reschedule slots.
  employee_id: string | null;
  // Display name of that provider (migration 0067); null when "any available".
  employee_name: string | null;
  duration: number;
  requested_start: string;
  confirmed_start: string | null;
  confirmed_end: string | null;
  checked_in_at: string | null;
  status: BookingRequestStatus;
  notes: string | null;
  created_at: string;
  // True when a full payment (succeeded sale) exists for the appointment
  // (migration 0068). Deposits don't count — the balance is still payable.
  paid: boolean;
};

// One row of my_staff_appointments() (0299): a booking-shaped appointment plus
// what became of it.
type StaffMadeAppointmentRow = MyBookingRequest & {
  appointment_id: string;
  appointment_status: string;
  tags: string[] | null;
  reschedule_count: number;
};

// Staff-side view of a request (members can read booking_requests directly).
export type StaffBookingRequest = {
  id: string;
  business_id: string;
  location_id: string | null;
  service_id: string | null;
  requested_start: string;
  status: BookingRequestStatus;
  notes: string | null;
  created_at: string;
  customer: { id: string; name: string; phone: string | null } | null;
  service: { id: string; name: string; duration: number; price: number } | null;
  location: { id: string; name: string } | null;
};

// ---------------------------------------------------------------------------
// Client: discovery
// ---------------------------------------------------------------------------
export function useBookableBusinesses(
  query: string,
  types: string[] = [],
  categories: string[] = [],
  coords?: { lat: number; lng: number } | null,
  radiusKm?: number | null,
) {
  return useQuery({
    queryKey: [
      'bookable-businesses',
      query,
      types,
      categories,
      coords?.lat ?? null,
      coords?.lng ?? null,
      radiusKm ?? null,
    ],
    queryFn: async (): Promise<BookableBusiness[]> => {
      const { data, error } = await supabase.rpc('search_bookable_businesses', {
        p_query: query.trim() || null,
        // Empty array = no filter (server treats null/empty the same).
        p_types: types.length > 0 ? types : null,
        p_categories: categories.length > 0 ? categories : null,
        // When coords are passed the server returns distance_km and sorts by it.
        p_lat: coords?.lat ?? null,
        p_lng: coords?.lng ?? null,
        p_radius_km: radiusKm ?? null,
      });
      if (error) throw error;
      return (data ?? []) as BookableBusiness[];
    },
  });
}

// Active service categories across bookable businesses — drives the discovery
// category filter (migration 0027).
export function useServiceCategories() {
  return useQuery({
    queryKey: ['service-categories'],
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.rpc('bookable_service_categories');
      if (error) throw error;
      return ((data ?? []) as { category: string }[]).map((r) => r.category);
    },
  });
}

export function useBusinessBookingInfo(businessId: string | undefined) {
  return useQuery({
    queryKey: ['business-booking-info', businessId],
    enabled: !!businessId,
    queryFn: async (): Promise<{
      locations: BookingLocation[];
      services: BookingService[];
      policy: BookingPolicy | null;
    }> => {
      const [locRes, svcRes, polRes] = await Promise.all([
        supabase.rpc('business_locations_public', { p_business_id: businessId! }),
        supabase.rpc('business_services_public', { p_business_id: businessId! }),
        supabase.rpc('business_booking_policy_public', { p_business_id: businessId! }),
      ]);
      if (locRes.error) throw locRes.error;
      if (svcRes.error) throw svcRes.error;
      if (polRes.error) throw polRes.error;
      return {
        locations: (locRes.data ?? []) as BookingLocation[],
        services: (svcRes.data ?? []) as BookingService[],
        policy: ((polRes.data ?? [])[0] as BookingPolicy | undefined) ?? null,
      };
    },
  });
}

// ---------------------------------------------------------------------------
// Client: my requests
// ---------------------------------------------------------------------------
export function useMyBookingRequests() {
  return useQuery({
    queryKey: ['my-booking-requests'],
    queryFn: async (): Promise<MyBookingRequest[]> => {
      // The outcome lookup (0287) rides along: if it fails the list still
      // loads, just without no-show / shop-cancelled corrections. So do the
      // visits the shop booked for this client (0299).
      const [{ data, error }, outcomes, staffMade] = await Promise.all([
        supabase.rpc('my_booking_requests'),
        supabase.rpc('my_booking_outcomes'),
        supabase.rpc('my_staff_appointments'),
      ]);
      if (error) throw error;
      const byRequest = new Map<string, BookingOutcome>(
        ((outcomes.data ?? []) as ({ request_id: string } & BookingOutcome)[]).map((o) => [
          o.request_id,
          { appointment_status: o.appointment_status, tags: o.tags ?? [] },
        ]),
      );
      const own = ((data ?? []) as MyBookingRequest[]).map((b) =>
        applyBookingOutcome(b, byRequest.get(b.id)),
      );
      // The server never returns an appointment that has a booking request,
      // so the two lists cannot overlap.
      const fromShop = ((staffMade.data ?? []) as StaffMadeAppointmentRow[]).map(
        ({ appointment_status, tags, reschedule_count: _moves, ...b }) =>
          staffAppointmentAsBooking(b, { appointment_status, tags: tags ?? [] }),
      );
      if (fromShop.length === 0) return own;
      // Same order my_booking_requests() returns: latest time first.
      return [...own, ...fromShop].sort(
        (a, b) =>
          new Date(b.confirmed_start ?? b.requested_start).getTime() -
          new Date(a.confirmed_start ?? a.requested_start).getTime(),
      );
    },
  });
}

// The caller's pending requests that still owe a REQUIRED deposit (0305):
// request id → cents. Such a request is not confirmed until the deposit is
// paid, so My bookings offers "Pay deposit" on it. If the lookup fails the
// list still loads, without that button.
export function useMyDepositsDue() {
  return useQuery({
    queryKey: ['my-deposits-due'],
    queryFn: async (): Promise<Map<string, number>> => {
      const { data, error } = await supabase.rpc('my_deposits_due');
      if (error) throw error;
      return new Map(
        ((data ?? []) as { request_id: string; amount_cents: number }[]).map((d) => [
          d.request_id,
          d.amount_cents,
        ]),
      );
    },
  });
}

// Shops that can take an in-app payment right now (0281: a connected Stripe
// account in the shop's mode with charges enabled — the same rule
// create-payment-intent applies). Seed shops and shops still onboarding are
// left out, so the app hides Pay now for them instead of failing at the server.
export function useBusinessesTakingPayments(businessIds: string[]) {
  const ids = [...new Set(businessIds)].sort();
  return useQuery({
    queryKey: ['businesses-taking-payments', ids],
    enabled: ids.length > 0,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await supabase.rpc('businesses_taking_payments', {
        p_business_ids: ids,
      });
      if (error) throw error;
      return new Set((data ?? []) as string[]);
    },
  });
}

export function useRequestBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      businessId: string;
      locationId: string;
      serviceId: string;
      requestedStart: string; // ISO
      notes?: string;
      employeeId?: string; // preferred provider
      // 0168: opt-in mirror photo consent. true records it against this
      // shop's customer record; false/undefined records nothing and never
      // blocks the booking.
      photoConsent?: boolean;
    }) => {
      const { data, error } = await supabase.rpc('request_booking', {
        p_business_id: input.businessId,
        p_location_id: input.locationId,
        p_service_id: input.serviceId,
        p_requested_start: input.requestedStart,
        p_notes: input.notes?.trim() || null,
        p_employee_id: input.employeeId ?? null,
        p_photo_consent: input.photoConsent === true,
        p_photo_consent_version: PHOTO_CONSENT_VERSION,
      });
      if (error) throw error;
      return data as string; // request id
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
      // A request sent without paying can owe a deposit: My bookings offers
      // "Pay deposit" from this list, and an unpaid request expires in 24 h.
      qc.invalidateQueries({ queryKey: ['my-deposits-due'] });
      qc.invalidateQueries({ queryKey: ['my-photo-consents'] });
    },
  });
}

// A hidden draft of the request (0309), made only so that a deposit can be
// paid on the last page of the booking form: a deposit is charged against a
// booking request, so one has to exist before the card sheet opens. The shop
// cannot see it and it is not in My bookings. The server turns it into the
// real request when the payment lands, and that is when the shop is told
// (once). A draft whose payment never lands is removed by the server; an
// unpaid request is still sent with useRequestBooking.
export function useStartBookingDraft() {
  return useMutation({
    mutationFn: async (input: {
      businessId: string;
      locationId: string;
      serviceId: string;
      requestedStart: string; // ISO
      notes?: string;
      employeeId?: string;
      photoConsent?: boolean;
    }) => {
      const args = {
        p_business_id: input.businessId,
        p_location_id: input.locationId,
        p_service_id: input.serviceId,
        p_requested_start: input.requestedStart,
        p_notes: input.notes?.trim() || null,
        p_employee_id: input.employeeId ?? null,
        p_photo_consent: input.photoConsent === true,
        p_photo_consent_version: PHOTO_CONSENT_VERSION,
      };
      const { data, error } = await supabase.rpc('start_booking_draft', args);
      if (!error) return data as string; // request id
      // A server without 0309 has no drafts: fall back to the request itself,
      // which is what paying a deposit was charged against before.
      if (error.code !== 'PGRST202') throw error;
      const plain = await supabase.rpc('request_booking', args);
      if (plain.error) throw plain.error;
      return plain.data as string;
    },
  });
}

// Client reschedules their own request. If it's still PENDING this just moves
// the requested time; if CONFIRMED, reschedule_booking_request (0032) moves the
// linked appointment too (clash-guarded for its provider).
export function useRescheduleBookingRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { requestId: string; start: Date }) => {
      const { error } = await supabase.rpc('reschedule_booking_request', {
        p_request_id: input.requestId,
        p_start: input.start.toISOString(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
      qc.invalidateQueries({ queryKey: ['my-deposits-due'] });
      qc.invalidateQueries({ queryKey: ['available-days'] });
      qc.invalidateQueries({ queryKey: ['available-slots'] });
    },
  });
}

// Client self-check-in ("I'm here"). Stamps the linked appointment's
// checked_in_at via the client_check_in RPC (0036) and notifies the shop.
export function useClientCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (requestId: string) => {
      const { error } = await supabase.rpc('client_check_in', { p_request_id: requestId });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
    },
  });
}

/** What "Cancel booking" did (client_cancel_booking, 0298).
 *  - cancelled: the booking is cancelled.
 *  - requested: it is inside the shop's cancellation window, so nothing was
 *    cancelled; the shop was told the client wants to cancel and decides.
 *  - already_requested: that request was sent before; the shop is not told twice. */
export type CancelBookingResult = {
  result: 'cancelled' | 'requested' | 'already_requested';
  business_name: string | null;
};

export function useCancelBookingRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (requestId: string): Promise<CancelBookingResult> => {
      const { data, error } = await supabase.rpc('client_cancel_booking', {
        p_request_id: requestId,
      });
      if (error) throw error;
      const row = (data ?? {}) as Partial<CancelBookingResult>;
      return {
        result:
          row.result === 'requested' || row.result === 'already_requested'
            ? row.result
            : 'cancelled',
        business_name: typeof row.business_name === 'string' ? row.business_name : null,
      };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
      // A cancelled request owes no deposit any more.
      qc.invalidateQueries({ queryKey: ['my-deposits-due'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Staff: review + respond
// ---------------------------------------------------------------------------
export function useBusinessBookingRequests(
  businessId: string | undefined,
  status: BookingRequestStatus | 'ALL' = 'PENDING',
) {
  return useQuery({
    queryKey: ['booking-requests', businessId, status],
    enabled: !!businessId,
    refetchInterval: 60_000, // realtime carries fast updates; safety-net poll
    queryFn: async (): Promise<StaffBookingRequest[]> => {
      let q = supabase
        .from('booking_requests')
        .select(
          'id, business_id, location_id, service_id, requested_start, status, notes, created_at, ' +
            'customer:customers(id, name, phone), service:services(id, name, duration, price), location:locations(id, name)',
        )
        .eq('business_id', businessId!)
        .order('requested_start', { ascending: true });
      if (status !== 'ALL') q = q.eq('status', status);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as StaffBookingRequest[];
    },
  });
}

export function useRespondToBookingRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      requestId: string;
      action: 'CONFIRM' | 'DECLINE';
      employeeId?: string;
      start?: string;
      end?: string;
    }) => {
      const { data, error } = await supabase.rpc('respond_to_booking_request', {
        p_request_id: input.requestId,
        p_action: input.action,
        p_employee_id: input.employeeId ?? null,
        p_start: input.start ?? null,
        p_end: input.end ?? null,
      });
      if (error) throw error;
      return data as string | null; // appointment id on confirm
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['booking-requests'] });
      qc.invalidateQueries({ queryKey: ['appointments'] });
      void vars;
    },
  });
}
