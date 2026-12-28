import { useQuery } from '@tanstack/react-query';
import { bookingEntitlement } from './bookingLogic';
import { supabase } from './supabase';

// Public business header for an arbitrary business (migration 0055). Use this
// instead of selecting `businesses` directly — RLS blocks non-members from
// reading that table. Returns null if the business isn't bookable (needs >=1
// active service + active location), so treat null as "not available".
export type BusinessPublic = {
  id: string;
  name: string;
  type: string;
  logo_url: string | null;
  description: string | null;
  avg_rating: number | null;
  review_count: number;
};

// Lets the business profile work without route params (deep link / QR entry).
// Discovery still passes the header as params for an instant first paint; this
// fills in the gaps and adds the rating, and is the sole source on a cold link.
export function useBusinessPublic(businessId?: string) {
  return useQuery({
    queryKey: ['business-public', businessId],
    enabled: !!businessId,
    queryFn: async (): Promise<BusinessPublic | null> => {
      const { data, error } = await supabase.rpc('business_public', { p_business_id: businessId! });
      if (error) throw error;
      return ((data ?? [])[0] as BusinessPublic | undefined) ?? null;
    },
  });
}

// The business's website, when it has one (business_website_public, 0316). A
// read of its own: business_public keeps its columns for the installed apps
// and the website. Any failure reads as "no website", so the shop page is
// never held up by it.
export function useBusinessWebsite(businessId?: string) {
  return useQuery({
    queryKey: ['business-website', businessId],
    enabled: !!businessId,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.rpc('business_website_public', {
        p_business_id: businessId!,
      });
      if (error) return null;
      return typeof data === 'string' && data.trim() ? data.trim() : null;
    },
  });
}

// Whether this business's plan lets it take NEW bookings (migration 0120's
// business_booking_enabled, surfaced to the client by 0126).
//
// Needed as its own read because business_public() returns null for THREE
// different reasons — no active service, no active location, or no booking
// entitlement — and the profile screen has to tell a client "this business
// doesn't take bookings through LUX" rather than a bare "not available". It
// also can't infer it from a null: discovery passes the name and type as route
// params, so the screen renders a complete-looking profile either way.
//
// Returns a tri-state `entitlement` (lib/bookingLogic) instead of a boolean. The
// tri-state exists because `data === undefined` used to mean two very different
// things — still loading, or the check failed — and both read as "bookable".
// Loading stays optimistic so the CTA doesn't flicker; a settled failure is
// 'unknown', and each call site decides what to do with that.
export function useBusinessBookingEnabled(businessId?: string) {
  const query = useQuery({
    queryKey: ['business-booking-enabled', businessId],
    enabled: !!businessId,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.rpc('business_booking_enabled', {
        b_id: businessId!,
      });
      if (error) throw error;
      return data !== false;
    },
  });
  // Deliberately NOT the raw query object: `data` is the field that caused the
  // bug, and spreading it back out invites the next caller to re-derive
  // `data !== false` and lose the loading/error distinction again. Callers get
  // the verdict, and `refetch` for the one place that re-asks before writing.
  return {
    entitlement: bookingEntitlement({
      data: query.data,
      isPending: query.isPending,
      isError: query.isError,
    }),
    isPending: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
  };
}
