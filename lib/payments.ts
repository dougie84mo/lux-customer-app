import { useMutation, useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { depositAppliedBySale, type SaleForDeposit } from './bookingLogic';

// Client → business appointment payments (Stripe Connect). This app is a pure
// RPC/edge-function consumer; the heavy lifting (PaymentIntent on the platform,
// transfer to the shop, sale reconciliation) lives in the business app's
// `create-payment-intent` + `connect-webhook` edge functions. See
// prompts/PAYMENTS_HANDOFF.md.

// functions.invoke surfaces non-2xx as a generic FunctionsHttpError; dig the JSON
// body out of the error context for the real reason (mirrors the business app's
// lib/payments.ts invokeError).
async function invokeError(error: unknown): Promise<Error> {
  const e = error as { message?: string; context?: Response };
  let detail = e.message ?? 'payments:errors.requestFailed';
  try {
    if (e.context) {
      const parsed = await e.context.json();
      if (parsed?.error) detail = parsed.error;
    }
  } catch {
    // keep the generic message
  }
  // The shop has no payment account yet (seed shops, or one still onboarding):
  // say so in the client's language instead of the raw server text.
  if (detail === 'business is not set up to take payments yet') {
    detail = 'payments:errors.shopNotReady';
  }
  return new Error(detail);
}

// ============================================================================
// Create a PaymentIntent for one of MY appointments (the client pay path).
//
// The edge function authorizes the caller as the appointment's customer
// (customers.user_id = auth.uid()) and DERIVES the price from the appointment's
// service + assigned stylist — the client cannot assert items or prices. Only
// the tip is client-supplied. Requires the appointment to have an assigned
// employee_id + service_id (enforced server-side). Returns a client_secret the
// app hands to the native Payment Sheet.
// ============================================================================
export type CreatePaymentIntentInput = {
  businessId: string;
  appointmentId: string;
  tipCents?: number;
  // The total this screen showed, WITH the Service fee (build V4). Sent only
  // when the screen had the server's quote: it tells the server the fee was
  // shown (so it may be charged), and the server refuses with
  // `payments:errors.amountChanged` if the total is no longer that. Left out,
  // the charge is the price alone.
  quotedAmountCents?: number;
};

// What the server would charge, from the same code that charges
// (`quote_only`). Null when there is nothing to show: the call failed or the
// server did not answer with a quote.
export type PaymentQuote = {
  amountCents: number;
  serviceFeeCents: number;
  feePayer: 'client' | 'split' | 'business';
};

function asQuote(data: unknown): PaymentQuote | null {
  const d = data as { quote?: boolean; amount_cents?: number; service_fee_cents?: number; fee_payer?: string } | null;
  if (!d || d.quote !== true || typeof d.amount_cents !== 'number') return null;
  return {
    amountCents: d.amount_cents,
    serviceFeeCents: typeof d.service_fee_cents === 'number' ? d.service_fee_cents : 0,
    feePayer: d.fee_payer === 'client' || d.fee_payer === 'split' ? d.fee_payer : 'business',
  };
}

// The Service fee for paying one of MY appointments. Quoted with no tip: a
// tip never carries the fee, so one quote holds whatever tip is picked.
export function usePaymentQuote(input: {
  businessId: string | undefined;
  appointmentId: string | undefined;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['payment-quote', input.businessId, input.appointmentId],
    enabled: !!input.businessId && !!input.appointmentId && (input.enabled ?? true),
    staleTime: 0,
    retry: false,
    queryFn: async (): Promise<PaymentQuote | null> => {
      const { data, error } = await supabase.functions.invoke('create-payment-intent', {
        body: {
          business_id: input.businessId,
          appointment_id: input.appointmentId,
          tip_cents: 0,
          quote_only: true,
          shows_service_fee: true,
        },
      });
      // No quote is not an error here: the screen shows no fee and pays the
      // price alone, and a real problem surfaces when the client taps Pay.
      if (error) return null;
      return asQuote(data);
    },
  });
}

// The same for a deposit or full prepay: by service on the booking step,
// before any request exists, or by request when the deposit is paid later
// from My bookings.
export function useDepositQuote(input: {
  businessId: string | undefined;
  serviceId?: string | undefined;
  bookingRequestId?: string | undefined;
  mode: 'deposit' | 'full';
  enabled?: boolean;
}) {
  const target = input.bookingRequestId
    ? { booking_request_id: input.bookingRequestId }
    : { service_id: input.serviceId };
  return useQuery({
    queryKey: ['deposit-quote', input.businessId, input.bookingRequestId ?? input.serviceId, input.mode],
    enabled:
      !!input.businessId && (!!input.bookingRequestId || !!input.serviceId) && (input.enabled ?? true),
    staleTime: 0,
    retry: false,
    queryFn: async (): Promise<PaymentQuote | null> => {
      const { data, error } = await supabase.functions.invoke('create-deposit-intent', {
        body: {
          business_id: input.businessId,
          ...target,
          mode: input.mode,
          quote_only: true,
          shows_service_fee: true,
        },
      });
      if (error) return null;
      return asQuote(data);
    },
  });
}

// Every intent-creating function also echoes the test/live mode the server
// resolved for the business and the matching publishable key (0163), so the
// Payment Sheet can be pointed at the right account before it opens — see
// syncStripeToIntent in lib/checkout.ts.
export type StripeIntentResponse = {
  stripe_mode?: 'test' | 'live';
  publishable_key?: string | null;
};

export type CreateIntentResponse = StripeIntentResponse & {
  client_secret: string;
  sale_id: string;
  amount_cents: number;
};

export function useCreatePaymentIntent() {
  return useMutation({
    mutationFn: async (input: CreatePaymentIntentInput): Promise<CreateIntentResponse> => {
      const { data, error } = await supabase.functions.invoke('create-payment-intent', {
        body: {
          business_id: input.businessId,
          appointment_id: input.appointmentId,
          tip_cents: input.tipCents ?? 0,
          ...(typeof input.quotedAmountCents === 'number'
            ? { shows_service_fee: true, quoted_amount_cents: input.quotedAmountCents }
            : {}),
        },
      });
      if (error) throw await invokeError(error);
      if (!data?.client_secret) throw new Error('payments:errors.noClientSecret');
      return data as CreateIntentResponse;
    },
  });
}

// ============================================================================
// Deposit at booking — charges a deposit (or full prepay) against a booking
// REQUEST (no appointment yet). The edge function authorizes the request's
// client (or staff), derives the amount from the service price + the business
// deposit policy, and returns a client_secret for the on-session Payment Sheet.
// When staff later confirm the request, a trigger links the deposit to the new
// appointment and final checkout auto-deducts it.
//
// mode: 'deposit' = the policy amount | 'full' = prepay the whole price.
// Guards (surfaced as errors): one deposit per request (409 if already paid);
// deposit_type='none' + mode:'deposit' → 400 (use 'full' for optional prepay).
// ============================================================================
export type DepositMode = 'deposit' | 'full';

export function useCreateDepositIntent() {
  return useMutation({
    mutationFn: async (input: {
      businessId: string;
      bookingRequestId: string;
      mode: DepositMode;
      // The total the booking step showed, with the Service fee. See
      // CreatePaymentIntentInput.quotedAmountCents.
      quotedAmountCents?: number;
    }): Promise<CreateIntentResponse> => {
      const { data, error } = await supabase.functions.invoke('create-deposit-intent', {
        body: {
          business_id: input.businessId,
          booking_request_id: input.bookingRequestId,
          mode: input.mode,
          ...(typeof input.quotedAmountCents === 'number'
            ? { shows_service_fee: true, quoted_amount_cents: input.quotedAmountCents }
            : {}),
        },
      });
      if (error) throw await invokeError(error);
      if (!data?.client_secret) throw new Error('payments:errors.noClientSecret');
      return data as CreateIntentResponse;
    },
  });
}

// ============================================================================
// Sale status — `pending` until the connect-webhook reconciles the charge; the
// money is only real once it reaches `succeeded`. RLS (migration 0057) lets the
// creator of a sale read it back, so the client who paid can poll their own.
// ============================================================================
export type SaleStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'refunded'
  | 'partially_refunded'
  | 'canceled';

export async function fetchSaleStatus(saleId: string): Promise<SaleStatus | null> {
  const { data, error } = await supabase
    .from('sales')
    .select('status')
    .eq('id', saleId)
    .maybeSingle();
  if (error) throw error;
  return (data?.status as SaleStatus) ?? null;
}

// Poll a sale until the webhook moves it off pending/processing
// (succeeded/failed/etc.). The native Payment Sheet confirms the charge
// client-side, but the sale is only reconciled — and we should only show
// "paid" — once the webhook lands. Returns the resolved status, or `pending` if
// it didn't settle within the window (caller treats that as "captured,
// finalizing", NOT paid).
export async function waitForSaleResolved(
  saleId: string,
  opts?: { tries?: number; intervalMs?: number },
): Promise<SaleStatus> {
  const tries = opts?.tries ?? 12;
  const intervalMs = opts?.intervalMs ?? 1500;
  for (let i = 0; i < tries; i++) {
    const status = await fetchSaleStatus(saleId);
    if (status && status !== 'pending' && status !== 'processing') return status;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, intervalMs));
  }
  return 'pending';
}

// ============================================================================
// My sale for an appointment — used to render a "Paid" receipt and hide the Pay
// button once I've already paid. RLS only returns sales I created, so this can't
// see a staff in-person sale for the same appointment (the edge function guards
// against double-charging on that side). Prefers a succeeded sale, else the most
// recent attempt.
// ============================================================================
export type MyAppointmentSale = {
  id: string;
  status: SaleStatus;
  gross_cents: number;
  tip_cents: number;
  /** The Service fee paid on top (build V4); not part of gross_cents. */
  service_fee_cents?: number;
  /** The deposit the server took off this payment (0336); null when the sale
   *  has no recorded figure (made before 0336). */
  deposit_applied_cents?: number | null;
  created_at: string;
};

// Note: the bookings list now reads its paid state from the `paid` flag on
// my_booking_requests (migration 0068) — a single source of truth — rather than
// a client-side booking_requests×sales join, which could disagree with the pay
// screen and leave a paid booking showing "Pay now".

// ============================================================================
// Receipts / payment history — the client's own sales via my_sales() (0248):
// sales I paid in the app, plus settled sales the shop rang up on my customer
// record (counter card, cash, products). Enriched with business + service names. my_booking_requests doesn't expose
// appointment_id, so we map appointment → service via the client's own
// booking_requests, and resolve names through the public RPCs (the client isn't
// a member, so it can't read businesses/services directly).
// ============================================================================
// The Service fee I paid on my own sales (my_sale_fees, 0321): it is in the
// amount charged and not in gross_cents, so a receipt adds it. A failed read
// leaves the receipts without the line rather than without the receipts.
async function fetchMySaleFees(saleId: string | null): Promise<Map<string, number>> {
  const fees = new Map<string, number>();
  const { data, error } = await supabase.rpc('my_sale_fees', { p_sale_id: saleId });
  if (error) return fees;
  for (const r of (data ?? []) as { sale_id: string; service_fee_cents: number | null }[]) {
    if (r.sale_id && (r.service_fee_cents ?? 0) > 0) fees.set(r.sale_id, r.service_fee_cents as number);
  }
  return fees;
}

// The deposit taken off a sale's price, as the server recorded it when it
// charged the card (sales.deposit_applied_cents, 0336; my_sale_deposits).
// sale id → cents, only for sales that have a recorded figure. A sale made
// before 0336 (or a failed read, or a server without the RPC yet) is not in
// the map, and the caller works it out from the deposits still standing
// (depositAppliedBySale), which goes wrong only once such a deposit is
// refunded after the visit was paid.
async function fetchMySaleDeposits(saleId: string | null): Promise<Map<string, number>> {
  const recorded = new Map<string, number>();
  const { data, error } = await supabase.rpc('my_sale_deposits', { p_sale_id: saleId });
  if (error) return recorded;
  for (const r of (data ?? []) as { sale_id: string; deposit_applied_cents: number | null }[]) {
    if (r.sale_id && r.deposit_applied_cents != null) {
      recorded.set(r.sale_id, Math.max(0, r.deposit_applied_cents));
    }
  }
  return recorded;
}

// Service names of visits the SHOP put on the calendar for me (walk-ins,
// visits staff scheduled): those have no booking request of mine, so the
// request lookup finds nothing for them. my_staff_appointments() (0299) is
// the client's own read of exactly those visits. appointment id → name.
// A failed read leaves those lines without a service name, as before.
async function fetchStaffMadeServiceNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const { data, error } = await supabase.rpc('my_staff_appointments');
  if (error) return names;
  for (const a of (data ?? []) as { appointment_id: string | null; service_name: string | null }[]) {
    if (a.appointment_id && a.service_name) names.set(a.appointment_id, a.service_name);
  }
  return names;
}

export type Receipt = {
  id: string;
  kind: string; // 'sale' | 'deposit' | 'no_show_fee' | 'late_cancel_fee' | …
  status: SaleStatus;
  gross_cents: number;
  tip_cents: number;
  // What I paid on top of the price for paying by card (build V4); 0 = none.
  service_fee_cents: number;
  // The deposit taken off this sale's price before the card was charged
  // (depositAppliedBySale); 0 on everything but a balance after a deposit.
  deposit_applied_cents: number;
  currency: string;
  created_at: string;
  businessName: string | null;
  serviceName: string | null;
};

export function useMyReceipts() {
  return useQuery({
    queryKey: ['my-receipts'],
    queryFn: async (): Promise<Receipt[]> => {
      const { data, error } = await supabase.rpc('my_sales', { p_sale_id: null });
      if (error) throw error;
      const rows = (data ?? []) as {
        id: string;
        appointment_id: string | null;
        business_id: string;
        kind: string;
        gross_cents: number;
        tip_cents: number;
        currency: string;
        status: SaleStatus;
        created_at: string;
      }[];
      if (rows.length === 0) return [];
      const fees = await fetchMySaleFees(null);
      // Recorded by the server where it is; worked out for older sales.
      const depositApplied = depositAppliedBySale(rows);
      for (const [id, cents] of await fetchMySaleDeposits(null)) {
        if (cents > 0) depositApplied.set(id, cents);
        else depositApplied.delete(id);
      }

      // appointment → service_id, via my own booking_requests (RLS select-own).
      const apptIds = [...new Set(rows.map((r) => r.appointment_id).filter(Boolean))] as string[];
      const apptToServiceId = new Map<string, string | null>();
      if (apptIds.length > 0) {
        const { data: brs, error: brErr } = await supabase
          .from('booking_requests')
          .select('appointment_id, service_id')
          .in('appointment_id', apptIds);
        if (brErr) throw brErr;
        for (const b of (brs ?? []) as { appointment_id: string | null; service_id: string | null }[]) {
          if (b.appointment_id) apptToServiceId.set(b.appointment_id, b.service_id);
        }
      }
      // Visits the shop made for me have no request: ask for those by name.
      const staffMadeNames = apptIds.some((id) => !apptToServiceId.has(id))
        ? await fetchStaffMadeServiceNames()
        : new Map<string, string>();

      // business → name + (service_id → name), via public RPCs.
      const bizIds = [...new Set(rows.map((r) => r.business_id).filter(Boolean))] as string[];
      const bizName = new Map<string, string>();
      const svcName = new Map<string, Map<string, string>>();
      await Promise.all(
        bizIds.map(async (bid) => {
          const [pubRes, svcRes] = await Promise.all([
            supabase.rpc('business_public', { p_business_id: bid }),
            supabase.rpc('business_services_public', { p_business_id: bid }),
          ]);
          const name = ((pubRes.data ?? [])[0] as { name?: string } | undefined)?.name;
          if (name) bizName.set(bid, name);
          const m = new Map<string, string>();
          for (const s of (svcRes.data ?? []) as { id: string; name: string }[]) m.set(s.id, s.name);
          svcName.set(bid, m);
        }),
      );

      return rows.map((r) => {
        const serviceId = r.appointment_id ? apptToServiceId.get(r.appointment_id) ?? null : null;
        const serviceName =
          (serviceId ? svcName.get(r.business_id)?.get(serviceId) : null) ??
          (r.appointment_id ? staffMadeNames.get(r.appointment_id) : null) ??
          null;
        return {
          id: r.id,
          kind: r.kind,
          status: r.status,
          gross_cents: r.gross_cents,
          tip_cents: r.tip_cents,
          service_fee_cents: fees.get(r.id) ?? 0,
          deposit_applied_cents: depositApplied.get(r.id) ?? 0,
          currency: r.currency,
          created_at: r.created_at,
          businessName: bizName.get(r.business_id) ?? null,
          serviceName,
        };
      });
    },
  });
}

// ============================================================================
// Receipt detail — one sale, fully enriched for its own page: business name +
// logo, the service it paid for, and the fee breakdown. RLS lets the sale's
// creator (or the shop) read it. Provider name is resolved on the screen from
// the cached my_booking_requests (which already carries employee_name).
// ============================================================================
export type ReceiptDetail = {
  id: string;
  kind: string;
  status: SaleStatus;
  gross_cents: number;
  tip_cents: number;
  // 0247: products and the sales tax on them, both INSIDE gross_cents.
  // Services = gross_cents - retail_cents - tax_cents; 0 / 0 on every sale
  // without retail (see receiptBreakdown in lib/productsLogic.ts).
  retail_cents: number;
  tax_cents: number;
  // What I paid on top of the price for paying by card (build V4); 0 = none.
  service_fee_cents: number;
  // The deposit taken off this sale's price before the card was charged; 0 on
  // everything but a balance paid after a deposit.
  deposit_applied_cents: number;
  processing_fee_cents: number;
  platform_fee_cents: number;
  currency: string;
  created_at: string;
  businessId: string;
  businessName: string | null;
  businessLogoUrl: string | null;
  serviceName: string | null;
  bookingRequestId: string | null;
  appointmentId: string | null;
  paymentRef: string | null;
};

export function useReceiptDetail(saleId: string | undefined) {
  return useQuery({
    queryKey: ['receipt', saleId],
    enabled: !!saleId,
    queryFn: async (): Promise<ReceiptDetail | null> => {
      // my_sales (0248), not the table: RLS on sales only shows sales I created,
      // and a sale with products is always rung up by the shop.
      const { data: rows, error } = await supabase.rpc('my_sales', { p_sale_id: saleId! });
      if (error) throw error;
      const data = ((rows ?? []) as unknown[])[0];
      if (!data) return null;
      const s = data as {
        id: string;
        business_id: string;
        appointment_id: string | null;
        booking_request_id: string | null;
        kind: string;
        gross_cents: number;
        tip_cents: number;
        retail_cents: number | null;
        tax_cents: number | null;
        processing_fee_cents: number | null;
        platform_fee_cents: number | null;
        currency: string;
        status: SaleStatus;
        created_at: string;
        stripe_payment_intent_id: string | null;
      };

      // Business header (name + logo) via the public RPC — the client isn't a
      // member, so it can't read businesses directly.
      const { data: pub } = await supabase.rpc('business_public', { p_business_id: s.business_id });
      const biz = ((pub ?? [])[0] as { name?: string; logo_url?: string | null } | undefined) ?? undefined;

      // Service name: resolve the booking's service_id (via my own booking_requests
      // row) against the public services RPC.
      let serviceName: string | null = null;
      const brId = s.booking_request_id;
      const apptId = s.appointment_id;
      if (brId || apptId) {
        let q = supabase.from('booking_requests').select('service_id');
        q = brId ? q.eq('id', brId) : q.eq('appointment_id', apptId!);
        const { data: br } = await q.maybeSingle();
        const serviceId = (br as { service_id?: string | null } | null)?.service_id ?? null;
        if (serviceId) {
          const { data: svcs } = await supabase.rpc('business_services_public', {
            p_business_id: s.business_id,
          });
          serviceName =
            ((svcs ?? []) as { id: string; name: string }[]).find((x) => x.id === serviceId)?.name ??
            null;
        }
        // A visit the shop made for me has no request to read the service from.
        if (!serviceName && apptId) {
          serviceName = (await fetchStaffMadeServiceNames()).get(apptId) ?? null;
        }
      }

      // A balance paid after a deposit: the deposit came off the price before
      // the card was charged. Worked out from my own sales, like the list.
      let depositAppliedCents = 0;
      if (s.kind === 'sale' && s.appointment_id) {
        // What the server recorded when it charged (0336) stays right after
        // the deposit is refunded; older sales fall back to the deposits
        // still standing.
        const recorded = (await fetchMySaleDeposits(s.id)).get(s.id);
        if (recorded != null) {
          depositAppliedCents = recorded;
        } else {
          const { data: mine } = await supabase.rpc('my_sales', { p_sale_id: null });
          depositAppliedCents = depositAppliedBySale((mine ?? []) as SaleForDeposit[]).get(s.id) ?? 0;
        }
      }

      return {
        id: s.id,
        kind: s.kind,
        status: s.status,
        gross_cents: s.gross_cents,
        tip_cents: s.tip_cents,
        retail_cents: s.retail_cents ?? 0,
        tax_cents: s.tax_cents ?? 0,
        service_fee_cents: (await fetchMySaleFees(s.id)).get(s.id) ?? 0,
        deposit_applied_cents: depositAppliedCents,
        processing_fee_cents: s.processing_fee_cents ?? 0,
        platform_fee_cents: s.platform_fee_cents ?? 0,
        currency: s.currency,
        created_at: s.created_at,
        businessId: s.business_id,
        businessName: biz?.name ?? null,
        businessLogoUrl: biz?.logo_url ?? null,
        serviceName,
        bookingRequestId: s.booking_request_id,
        appointmentId: s.appointment_id,
        paymentRef: s.stripe_payment_intent_id,
      };
    },
  });
}

// ============================================================================
// Deposit already paid toward a booking — sum of my succeeded 'deposit' sales for
// this request/appointment. The pay screen deducts it from the balance shown so
// the total matches what the edge function actually charges (it auto-applies the
// deposit server-side). RLS returns only my own sales.
// ============================================================================
export function useMyDepositApplied(opts: {
  bookingRequestId?: string;
  appointmentId?: string;
}) {
  const { bookingRequestId, appointmentId } = opts;
  return useQuery({
    queryKey: ['my-deposit-applied', bookingRequestId, appointmentId],
    enabled: !!(bookingRequestId || appointmentId),
    queryFn: async (): Promise<number> => {
      const filters: string[] = [];
      if (bookingRequestId) filters.push(`booking_request_id.eq.${bookingRequestId}`);
      if (appointmentId) filters.push(`appointment_id.eq.${appointmentId}`);
      let q = supabase.from('sales').select('gross_cents, status').eq('kind', 'deposit');
      if (filters.length > 0) q = q.or(filters.join(','));
      const { data, error } = await q;
      if (error) throw error;
      return ((data ?? []) as { gross_cents: number; status: SaleStatus }[])
        .filter((r) => r.status === 'succeeded')
        .reduce((sum, r) => sum + r.gross_cents, 0);
    },
  });
}

// A sale that still stands as the payment for its visit: paid, or paid and
// then refunded in part (a shop can refund part of a payment since build V4).
export function isPaidSaleStatus(status: SaleStatus | null | undefined): boolean {
  return status === 'succeeded' || status === 'partially_refunded';
}

export function useMyAppointmentSale(appointmentId: string | undefined) {
  return useQuery({
    queryKey: ['my-appointment-sale', appointmentId],
    enabled: !!appointmentId,
    queryFn: async (): Promise<MyAppointmentSale | null> => {
      // Only full payments (kind 'sale') count as "paid" here — a deposit is
      // partial, so the balance is still owed and the pay screen should let the
      // client pay it (the server auto-deducts the deposit).
      const { data, error } = await supabase
        .from('sales')
        .select('id, status, gross_cents, tip_cents, created_at')
        .eq('appointment_id', appointmentId!)
        .eq('kind', 'sale')
        .order('created_at', { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as MyAppointmentSale[];
      if (rows.length === 0) return null;
      // A payment refunded in part is still the payment for this visit
      // (isPaidSaleStatus); refunded in full, the visit can be paid again.
      const sale = rows.find((r) => isPaidSaleStatus(r.status)) ?? rows[0];
      // The Service fee is in what was charged and not in gross_cents (V4).
      const fees = await fetchMySaleFees(sale.id);
      const deposits = await fetchMySaleDeposits(sale.id);
      return {
        ...sale,
        service_fee_cents: fees.get(sale.id) ?? 0,
        deposit_applied_cents: deposits.get(sale.id) ?? null,
      };
    },
  });
}
