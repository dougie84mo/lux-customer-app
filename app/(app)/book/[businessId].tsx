import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SmsStartNotice } from '@/components/SmsStartNotice';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Avatar,
  Banner,
  Button,
  Card,
  Checkbox,
  Chip,
  Dialog,
  Divider,
  Icon,
  Menu,
  Portal,
  Snackbar,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { WrappingTextButton } from '@/components/WrappingTextButton';
import { useFormat } from '@/lib/format';
import { tMessage } from '@/lib/i18n';
import { ownTimeClashText } from '@/lib/ownTimeClashText';
import { SelectableChip } from '@/components/SelectableChip';
import { SlotPicker } from '@/components/SlotPicker';
import { avatarUrl, initialsOf } from '@/lib/avatars';
import {
  BookingPolicy,
  depositAmountCents,
  depositAppliesAtBooking,
  useBusinessBookingInfo,
  useRequestBooking,
  useStartBookingDraft,
} from '@/lib/booking';
import { useDepositCheckout } from '@/lib/checkout';
import { DepositMode, useDepositQuote, waitForSaleResolved } from '@/lib/payments';
import {
  BOOKING_UNAVAILABLE_MESSAGE,
  centredRowOffset,
  shownServiceFeeCents,
  bookingErrorMessage,
  photoConsentPrompt,
  shopEmailStartsOn,
  shopPhotosAsk,
  shopTextStartsOn,
  shopTextState,
  smsConsentPrompt,
  toE164US,
} from '@/lib/bookingLogic';
import {
  SMS_CONSENT_CHECKBOX_LABEL,
  SMS_CONSENT_CTA,
  SMS_CONSENT_VERSION,
  useMySmsStatus,
  useSetSmsConsent,
} from '@/lib/smsConsent';
import {
  PHOTO_CONSENT_VERSION,
  fetchMyPhotoConsents,
  photoConsentSentence,
  useGrantPhotoConsent,
  useMyPhotoConsents,
} from '@/lib/photoConsent';
import { fetchMyShopPrefs, useMarkShopPhotosAsked, useMyShopPref, useSetShopPrefs } from '@/lib/shopPrefs';
import { useBusinessTrainingCapture } from '@/lib/trainingConsent';
import { useBusinessBookingEnabled, useBusinessPublic } from '@/lib/businessDetail';
import {
  ANY_PROVIDER_ID,
  useBookableProviders,
  useBookableProvidersForService,
  useServicesForProvider,
} from '@/lib/schedules';
import { FormScreen } from '@/components/form/FormScreen';

// Whether a policy has anything worth showing the client.
function hasPolicy(p: BookingPolicy): boolean {
  return (
    !!p.cancellation_window_hours ||
    p.no_show_fee > 0 ||
    p.late_cancel_fee > 0 ||
    !!p.cancellation_policy
  );
}

// Each part of the booking is its own step so the flow can later be reordered /
// customized per business (e.g. provider-first). The status strip at the top
// lets the client jump back to any completed step to change an earlier choice;
// forward jumps are gated on the in-between steps being complete.
//
// The last step, Send, is the only place a request leaves the phone (Doug, hand
// test R2.34, 2026-12-18): "4. Confirm" only continues to it. With a deposit it
// offers to pay first; the shop hears about the request once, when the client
// has finished this page, and never if they leave it.
const STEPS = ['service', 'provider', 'time', 'confirm', 'send'] as const;
const CONFIRM_STEP = 3;
const SEND_STEP = 4;

function BookScreen({ onBooked }: { onBooked: () => void }) {
  const theme = useTheme();
  const { t, i18n } = useTranslation(['booking', 'common', 'inbox', 'photos', 'payments']);
  // Consent wording is versioned and carrier-reviewed, so it stays English;
  // other languages get a plain-language note above it.
  const consentInEnglishOnly = i18n.language !== 'en';
  const f = useFormat();
  const { businessId, name, serviceId: initialServiceId } = useLocalSearchParams<{
    businessId: string;
    name?: string;
    serviceId?: string;
  }>();
  const { data: info, isLoading, error, refetch: refetchInfo } = useBusinessBookingInfo(businessId);
  // A page left open keeps the shop's terms as they were when it loaded, and
  // nothing asked again: a deposit the shop switched on meanwhile was not
  // shown, and the client sent a request without seeing it (hand test V4.61,
  // 1/1/27). So the terms are read again each time the page comes back into
  // view, and once more before "5. Send" opens (onContinue).
  useFocusEffect(
    useCallback(() => {
      void refetchInfo();
    }, [refetchInfo]),
  );
  const { data: pub } = useBusinessPublic(businessId);
  // Reachable by deep link even though discovery filters unbookable businesses
  // out (0126). Without this the whole four-step flow runs and only fails at
  // submit, where 0120's trigger returns a message written for salon owners.
  //
  // The flow is blocked only on a definite 'disabled' — an entitlement check
  // that FAILED ('unknown') must not lock a client out of a shop that is
  // probably fine. Instead onSubmit re-asks before it sends, and the submit
  // catch maps the trigger's rejection to client-facing copy either way.
  const bookingCheck = useBusinessBookingEnabled(businessId);
  const entitlement = bookingCheck.entitlement;
  const bizName = name ?? pub?.name; // params on deep-tap; RPC on a cold deep link
  const requestBooking = useRequestBooking();
  const startDraft = useStartBookingDraft();
  const { runDepositCheckout, processing, nativeAvailable } = useDepositCheckout();
  const qc = useQueryClient();

  const [step, setStep] = useState(0); // 0 Service · 1 Provider · 2 Time · 3 Confirm · 4 Send
  // The five steps sit on one row that slides sideways (Doug, 12/29); the row
  // keeps the step the client is on in view.
  const stepRow = useRef<ScrollView>(null);
  const stepSpots = useRef<({ x: number; width: number } | undefined)[]>([]);
  const stepRowWidth = useRef(0);
  const stepRowContent = useRef(0);
  const showStepInRow = useCallback((index: number, animated: boolean) => {
    const spot = stepSpots.current[index];
    if (!spot || !stepRowWidth.current) return;
    stepRow.current?.scrollTo({
      x: centredRowOffset(spot.x, spot.width, stepRowWidth.current, stepRowContent.current),
      animated,
    });
  }, []);
  useEffect(() => {
    showStepInRow(step, true);
  }, [step, showStepInRow]);
  // A payment made on the Send step: the card sheet through to the server's
  // answer, then the "Deposit paid" card in place of the form.
  const [paying, setPaying] = useState(false);
  const [done, setDone] = useState<'paid' | 'finalizing' | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  // May be preselected when arriving from the business profile's service menu.
  const [serviceId, setServiceId] = useState<string | null>(initialServiceId ?? null);
  const [providerId, setProviderId] = useState<string | null>(null);
  // Provider-first filter on the Service step: null = "Any barber" (all services);
  // a provider id narrows the service list to that barber's capabilities.
  const [serviceFilterProvider, setServiceFilterProvider] = useState<string | null>(null);
  const [locationMenu, setLocationMenu] = useState(false);
  const [when, setWhen] = useState<Date | null>(null);
  const [notes, setNotes] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  // Mirror photos are agreed per shop and never on this form: the fold on the
  // Confirm step only says where the client stands, and the question is put
  // in a pop-up once the booking is in (askPhotosAfterBooking).
  const { data: myConsents } = useMyPhotoConsents();
  // 0236: a line under the photo card when this salon takes part in LUX AI
  // training. Information only, never a box — the opt-in is in Settings.
  const { data: salonTrains } = useBusinessTrainingCapture(businessId);
  const existingConsent = myConsents?.find((c) => c.business_id === businessId) ?? null;
  const consentPrompt = photoConsentPrompt(info?.policy, existingConsent, PHOTO_CONSENT_VERSION);
  // Texts and email for THIS shop (0317). The boxes start from what the client
  // saved for the shop; a shop they never chose for starts with texts
  // unticked. `null` = not touched on this form, and only a touched box is
  // saved. Texts also need the app-wide consent (0174): without it the box is
  // the consent box, recorded as its own row with source booking_confirm.
  const { pref: shopPref } = useMyShopPref(businessId);
  const setShopPrefs = useSetShopPrefs();
  const [smsChoice, setSmsChoice] = useState<boolean | null>(null);
  const [emailChoice, setEmailChoice] = useState<boolean | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [smsPhone, setSmsPhone] = useState('');
  const { data: smsStatus } = useMySmsStatus();
  const setSmsConsent = useSetSmsConsent();
  const smsPrompt = smsConsentPrompt(smsStatus, SMS_CONSENT_VERSION);
  const smsOptIn = smsChoice ?? shopTextStartsOn(smsPrompt, shopPref);
  const emailOn = emailChoice ?? shopEmailStartsOn(shopPref);
  const textState = shopTextState(smsPrompt, smsOptIn);
  // The mirror photo pop-up, open after a booking at a shop that has not
  // been asked about. `next` is where its answer leads.
  const grantPhotos = useGrantPhotoConsent();
  const markPhotosAsked = useMarkShopPhotosAsked();
  const [photoAsk, setPhotoAsk] = useState<{ customerId: string; next: 'bookings' | 'stay' } | null>(null);
  const [photoAskBusy, setPhotoAskBusy] = useState(false);
  // The pop-up sits above every screen, so it steps aside while its privacy
  // link is open and comes back with the form.
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const smsPhoneE164 = toE164US(smsPhone) ?? smsStatus?.phone_e164 ?? null;
  const smsNeedsPhone = smsPrompt === 'checkbox' && !smsStatus?.phone_e164;
  const [feedback, setFeedback] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Service list: all active services, or — when a barber filter is set —
  // just that provider's capabilities (provider-first booking, RPC 0061).
  const servicesForProvider = useServicesForProvider(businessId, serviceFilterProvider ?? undefined);
  const services = useMemo(
    () => (serviceFilterProvider ? servicesForProvider.data ?? [] : info?.services ?? []),
    [serviceFilterProvider, servicesForProvider.data, info?.services],
  );

  // A selected serviceId may become invalid — a "book again" service that's been
  // removed, or one the newly-filtered barber doesn't offer. Once the relevant
  // list has loaded, drop a stale id so the user picks fresh instead of being
  // stuck on a phantom (invisible) selection.
  useEffect(() => {
    if (serviceId && services.length > 0 && !services.some((s) => s.id === serviceId)) {
      setServiceId(null);
    }
  }, [serviceId, services]);

  // Provider list narrows to those who can do the chosen service (capabilities,
  // migration 0037); before a service is picked, show all bookable providers.
  const allProviders = useBookableProviders(businessId);
  const serviceProviders = useBookableProvidersForService(businessId, serviceId ?? undefined);
  const providers = (serviceId ? serviceProviders.data : allProviders.data) ?? [];

  // Auto-select the only location when there's just one. We keep location quiet
  // in the flow — most clients are booking the exact shop they tapped into.
  const locations = info?.locations ?? [];
  const effectiveLocationId = locationId ?? (locations.length === 1 ? locations[0].id : null);
  const selectedLocation = locations.find((l) => l.id === effectiveLocationId);

  // Arriving with the service already chosen ("Book again", or a service tapped
  // on the shop's page): open on Provider, the first thing left to choose. Done
  // once, when the shop's details have loaded, and only if that service is
  // still offered and the location is settled; otherwise the form stays on
  // Service. A layout effect, so the Service step is never shown first.
  const landed = useRef(false);
  useLayoutEffect(() => {
    if (landed.current || !info) return;
    landed.current = true;
    if (
      initialServiceId &&
      serviceId === initialServiceId &&
      step === 0 &&
      !!effectiveLocationId &&
      (info.services ?? []).some((s) => s.id === initialServiceId)
    ) {
      setStep(1);
    }
  }, [info, initialServiceId, serviceId, step, effectiveLocationId]);
  const selectedService = services.find((s) => s.id === serviceId);
  // Require an explicit acknowledgement only when the shop has a real policy.
  const needsAck = !!info?.policy && hasPolicy(info.policy);
  const anyProvider = providerId === ANY_PROVIDER_ID;
  const selectedProvider = providers.find((p) => p.id === providerId);
  // Deposit at booking (only when the policy is timed to the request). The
  // amount shown is derived from the policy; the server re-derives the real
  // charge. Inert until business_booking_policy_public exposes the deposit cols.
  const depositApplies = depositAppliesAtBooking(info?.policy);
  const depositRequired = info?.policy?.deposit_required ?? false;
  const depositCents = depositAmountCents(info?.policy, selectedService?.price);
  // "Prepay the full price instead" says nothing new when the deposit already
  // is the full price.
  const fullPriceCents = selectedService ? Math.round(selectedService.price * 100) : null;
  const canPrepayFull = depositCents == null || fullPriceCents == null || depositCents < fullPriceCents;
  // The Service fee on the deposit and on a full prepay, when this shop has
  // the client pay one (build V4). The server's figures; with no quote no fee
  // is shown and none is charged.
  const depositQuote = useDepositQuote({
    businessId: typeof businessId === 'string' ? businessId : undefined,
    serviceId: selectedService?.id,
    mode: 'deposit',
    enabled: depositApplies,
  });
  const fullQuote = useDepositQuote({
    businessId: typeof businessId === 'string' ? businessId : undefined,
    serviceId: selectedService?.id,
    mode: 'full',
    enabled: depositApplies && canPrepayFull,
  });
  const depositFeeCents = shownServiceFeeCents(depositQuote.data);
  const fullFeeCents = shownServiceFeeCents(fullQuote.data);
  const forfeitCancel = info?.policy?.deposit_forfeit_on_cancel;
  const forfeitNoShow = info?.policy?.deposit_forfeit_on_no_show;
  const busy = requestBooking.isPending || paying || processing;

  // Per-step completion drives both the Next button and which status tabs are
  // reachable. Index matches STEPS: Service / Provider / Time / Confirm / Send
  // (Send is the end of the form, so it is never "complete").
  const stepComplete = useMemo(
    () => [
      !!effectiveLocationId && !!serviceId,
      !!providerId,
      !!when,
      !needsAck || acknowledged,
      false,
    ],
    [effectiveLocationId, serviceId, providerId, when, needsAck, acknowledged],
  );
  const canContinue = stepComplete[step];
  // Backward is always allowed; forward only when every in-between step is done.
  const canGoToStep = (target: number) =>
    target <= step || stepComplete.slice(0, target).every(Boolean);
  const goToStep = (target: number) => {
    if (busy || !canGoToStep(target)) return;
    setValidationError(null);
    // Send opens only through Confirm's own checks.
    if (target === SEND_STEP && step !== SEND_STEP) void onContinue();
    else setStep(target);
  };

  // Switching the barber filter changes the provider context: reset provider +
  // time; the stale-service effect drops the service if the barber can't do it.
  const onChangeFilter = (id: string | null) => {
    setServiceFilterProvider(id);
    setProviderId(null);
    setWhen(null);
  };

  // Provider photo (or initials) at a given size — leading element of a row.
  const providerAvatar = (avatar_path?: string | null, who?: string, size = 40) => {
    const uri = avatarUrl(avatar_path);
    return uri ? (
      <Avatar.Image size={size} source={{ uri }} />
    ) : (
      <Avatar.Text size={size} label={initialsOf(who)} />
    );
  };

  // What the form holds, or null (with the reason shown) when something the
  // Confirm step asks for is missing.
  const readForm = () => {
    setValidationError(null);
    const fail = (message: string) => {
      setValidationError(message);
      return null;
    };
    if (!businessId) return null;
    if (!effectiveLocationId) return fail(t('book.validation.location'));
    if (!serviceId) return fail(t('book.validation.service'));
    if (!providerId) return fail(t('book.validation.provider'));
    if (!when) return fail(t('book.validation.time'));
    if (needsAck && !acknowledged) return fail(t('book.validation.acknowledge'));
    if (smsPrompt === 'checkbox' && smsOptIn && !smsPhoneE164) {
      // The number field is inside the fold: open it so the message has a target.
      setPrefsOpen(true);
      return fail(t('book.validation.smsPhone'));
    }
    return {
      businessId,
      locationId: effectiveLocationId,
      serviceId,
      requestedStart: when.toISOString(),
      notes: notes || undefined,
      // "Any available" → no preferred provider; staff assigns at confirm.
      employeeId: anyProvider ? undefined : providerId,
      // Photo consent is no longer given on this form (the pop-up after the
      // booking records it), so the request never carries one.
      photoConsent: false,
    };
  };

  // "4. Confirm" → Send. Nothing is sent here.
  const onContinue = async () => {
    if (!readForm()) return;
    // The shop's terms as they are now. If they are not the ones on screen,
    // stay on "4. Confirm": it redraws with the new policy and deposit, the
    // tick is asked for again, and the next tap goes on. A failed read keeps
    // what is on screen; the server decides about the deposit either way.
    const shown = JSON.stringify(info?.policy ?? null);
    const fresh = await refetchInfo();
    if (fresh.data && JSON.stringify(fresh.data.policy ?? null) !== shown) {
      setAcknowledged(false);
      return setFeedback(
        t('book.termsChanged', { business: bizName ?? t('book.notTaking.thisBusiness') }),
      );
    }
    // The entitlement check settled without an answer. Browsing stayed open on
    // purpose, but we don't offer to send a request we can't stand behind: ask
    // once more, and stop here if the answer comes back no. If the retry fails
    // too, fall through — the server is the authority and the send has the copy.
    if (entitlement === 'unknown') {
      const recheck = await bookingCheck.refetch();
      if (recheck.data === false) return setFeedback(tMessage(BOOKING_UNAVAILABLE_MESSAGE) ?? null);
    }
    setStep(SEND_STEP);
  };

  // This shop's text and email choices are saved BEFORE the request goes out,
  // so the shop's first text ("request received") already follows them. A
  // first text opt-in is its own consent record. Neither may stop the booking:
  // on a failure say so and carry on.
  const saveShopChoices = async () => {
    if (!businessId) return;
    try {
      if (smsPrompt === 'checkbox' && smsOptIn && smsPhoneE164) {
        await setSmsConsent.mutateAsync({ phoneE164: smsPhoneE164, on: true, source: 'booking_confirm' });
      }
      const sms = smsPrompt !== 'hidden' && smsChoice !== null ? smsChoice : undefined;
      const email = emailChoice !== null ? emailChoice : undefined;
      if (sms !== undefined || email !== undefined) {
        await setShopPrefs.mutateAsync({ businessId, sms, email });
      }
    } catch (err: any) {
      setFeedback(err?.message ?? t('book.prefs.saveFailed'));
    }
  };

  // After a booking at a shop that takes mirror photos: ask once, in a pop-up.
  // Read fresh, because the booking itself may have just made the client
  // record the consent hangs on. Returns whether the pop-up opened. Any
  // failure means no pop-up now; the next booking there asks.
  const askPhotosAfterBooking = async (next: 'bookings' | 'stay'): Promise<boolean> => {
    if (!businessId || !info?.policy?.photo_capture_enabled) return false;
    try {
      const [consents, prefs] = await Promise.all([
        qc.fetchQuery({ queryKey: ['my-photo-consents'], queryFn: fetchMyPhotoConsents, staleTime: 0 }),
        qc.fetchQuery({ queryKey: ['my-shop-prefs'], queryFn: fetchMyShopPrefs, staleTime: 0 }),
      ]);
      const consent = consents.find((c) => c.business_id === businessId);
      const pref = prefs.find((p) => p.business_id === businessId);
      if (!consent || !shopPhotosAsk(consent, pref, PHOTO_CONSENT_VERSION)) return false;
      setPhotoAsk({ customerId: consent.customer_id, next });
      return true;
    } catch {
      return false;
    }
  };

  // "Allow" records the photo consent for this shop; either answer records
  // that the question was put, so it is not asked there again.
  const answerPhotoAsk = async (allow: boolean) => {
    if (!photoAsk || !businessId) return;
    setPhotoAskBusy(true);
    try {
      if (allow) await grantPhotos.mutateAsync({ customerId: photoAsk.customerId });
      await markPhotosAsked.mutateAsync({ businessId });
    } catch (err: any) {
      setFeedback(err?.message ?? t('book.photoAsk.failed'));
    } finally {
      setPhotoAskBusy(false);
      const next = photoAsk.next;
      setPhotoAsk(null);
      if (next === 'bookings') toBookings();
    }
  };

  // The booking is in: off to My bookings, and the next visit to this shop
  // starts a new form.
  const toBookings = () => {
    router.replace('/(app)/my-bookings');
    onBooked();
  };

  // "Send request" / "Continue without paying": the request goes to the shop
  // now. With a required deposit it waits unpaid (My bookings › Pay deposit)
  // and expires after 24 hours.
  const onSend = async () => {
    const form = readForm();
    if (!form) return;
    try {
      await saveShopChoices();
      await requestBooking.mutateAsync(form);
      // The pop-up's answer goes on to My bookings.
      if (await askPhotosAfterBooking('bookings')) return;
      toBookings();
    } catch (err: any) {
      // 0120's trigger says "Add a seat to start taking bookings." — copy for the
      // salon owner, never for their client. Only that one rejection is
      // rewritten; every other failure keeps its own message.
      setFeedback(ownTimeClashText(err) ?? tMessage(bookingErrorMessage(err, t('book.sendFailed'))) ?? null);
    }
  };

  // "Pay deposit" / "Prepay the full price instead". A deposit is charged
  // against a booking request, so a hidden draft of it is made first (0309):
  // the shop cannot see it, and the server turns it into the request when the
  // payment lands — which is when the shop is told, once, deposit included.
  // Closing the card sheet sends nothing; each try makes its own draft and the
  // server clears the unused ones.
  const onPay = async (mode: DepositMode) => {
    const form = readForm();
    if (!form) return;
    setPaying(true);
    try {
      await saveShopChoices();
      const draftId = await startDraft.mutateAsync(form);
      const result = await runDepositCheckout({
        businessId: form.businessId,
        bookingRequestId: draftId,
        mode,
        // Only with a quote on screen: this is what lets the fee be charged.
        quotedAmountCents: (mode === 'full' ? fullQuote.data : depositQuote.data)?.amountCents,
        merchantName: bizName ?? 'LUX Booking',
      });
      if (result.status === 'canceled') return;
      if (result.status === 'failed') {
        setFeedback(tMessage(result.error) ?? t('payments:resolved.failed'));
        // The usual reason is a total that moved: show the new one.
        depositQuote.refetch();
        fullQuote.refetch();
        return;
      }
      const resolved = result.saleId ? await waitForSaleResolved(result.saleId) : 'pending';
      qc.invalidateQueries({ queryKey: ['my-receipts'] });
      qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
      qc.invalidateQueries({ queryKey: ['my-deposits-due'] });
      qc.invalidateQueries({ queryKey: ['my-photo-consents'] });
      if (resolved === 'succeeded' || resolved === 'pending' || resolved === 'processing') {
        setDone(resolved === 'succeeded' ? 'paid' : 'finalizing');
        // Paid: the request is in and the client record exists, so the photo
        // question can be put over the "Deposit paid" card.
        if (resolved === 'succeeded') await askPhotosAfterBooking('stay');
      } else {
        setFeedback(t(`payments:resolved.${resolved}`));
      }
    } catch (err: any) {
      setFeedback(ownTimeClashText(err) ?? tMessage(bookingErrorMessage(err, t('book.sendFailed'))) ?? null);
    } finally {
      setPaying(false);
    }
  };

  // Left the screen with the "Deposit paid" card showing (a tab, the hardware
  // back): that booking is finished, so the next visit starts a new form.
  const finished = useRef(false);
  useEffect(() => {
    finished.current = done != null;
  }, [done]);
  useFocusEffect(
    useCallback(
      () => () => {
        if (finished.current) onBooked();
      },
      [onBooked],
    ),
  );

  const goNext = () => {
    setValidationError(null);
    if (step < CONFIRM_STEP) setStep((s) => s + 1);
    else if (step === CONFIRM_STEP) void onContinue();
    else void onSend();
  };
  const goBack = () => {
    setValidationError(null);
    if (done) toBookings();
    else if (step > 0) setStep((s) => s - 1);
    else router.back();
  };

  // The booking at a glance: on Confirm, and again on Send with the notes.
  const summaryCard = (withNotes: boolean) => (
    <Card mode="outlined" style={styles.review}>
      <Card.Content>
        <SummaryRow label={t('book.summary.service')} value={selectedService?.name ?? '—'} />
        {selectedService ? (
          <SummaryRow
            label={t('book.summary.price')}
            value={t('book.priceDuration', {
              price: f.price(selectedService.price),
              duration: f.duration(selectedService.duration),
            })}
          />
        ) : null}
        <SummaryRow
          label={t('book.summary.provider')}
          value={anyProvider ? t('book.anyAvailable') : selectedProvider?.name ?? '—'}
        />
        {selectedLocation ? (
          <SummaryRow label={t('book.summary.location')} value={selectedLocation.name} />
        ) : null}
        <SummaryRow
          label={t('book.summary.when')}
          value={when ? f.date(when, 'weekdayDateTime') : '—'}
        />
        {withNotes && notes.trim() ? (
          <SummaryRow label={t('book.summary.notes')} value={notes.trim()} />
        ) : null}
      </Card.Content>
    </Card>
  );

  const bizLogo = avatarUrl(pub?.logo_url);
  const bizDisplayName = bizName ?? t('payments:labels.theBusiness');

  // -- Selectable choice card (service / provider rows) ----------------------
  const ChoiceCard = ({
    selected,
    onPress,
    leading,
    title,
    subtitle,
  }: {
    selected: boolean;
    onPress: () => void;
    leading?: React.ReactNode;
    title: string;
    subtitle?: string;
  }) => (
    <Card
      mode={selected ? 'contained' : 'outlined'}
      onPress={onPress}
      style={[styles.choice, selected && { borderColor: theme.colors.primary, borderWidth: 1.5 }]}
    >
      <Card.Content style={styles.choiceRow}>
        {leading ? <View style={styles.choiceLeading}>{leading}</View> : null}
        <View style={{ flex: 1 }}>
          <Text variant="titleSmall" style={{ fontWeight: '600' }}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <Icon
          source={selected ? 'check-circle' : 'circle-outline'}
          size={22}
          color={selected ? theme.colors.primary : theme.colors.onSurfaceVariant}
        />
      </Card.Content>
    </Card>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Appbar.Header mode="small" elevated>
        <Appbar.BackAction onPress={goBack} />
        <Appbar.Content
          title={bizName ? t('book.titleWithBusiness', { business: bizName }) : t('book.title')}
        />
      </Appbar.Header>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
            {error.message}
          </Text>
        </View>
      ) : entitlement === 'disabled' ? (
        <View style={styles.center}>
          <Text variant="titleMedium" style={styles.centerTitle}>
            {t('book.notTaking.title')}
          </Text>
          <Text
            variant="bodyMedium"
            style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 8 }}
          >
            {t('book.notTaking.body', { business: bizName ?? t('book.notTaking.thisBusiness') })}
          </Text>
        </View>
      ) : done ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          <Card>
            <Card.Content style={styles.doneContent}>
              {done === 'paid' ? (
                <>
                  {bizLogo ? (
                    <Avatar.Image size={72} source={{ uri: bizLogo }} />
                  ) : (
                    <Avatar.Text size={72} label={initialsOf(bizDisplayName)} />
                  )}
                  <View style={styles.paidBadgeRow}>
                    <Avatar.Icon size={22} icon="check" color="#fff" style={styles.paidBadge} />
                    <Text variant="titleMedium" style={styles.paidLabel}>
                      {t('payments:labels.depositPaid')}
                    </Text>
                  </View>
                  <Text variant="titleMedium" style={styles.doneTitle}>
                    {t('payments:deposit.reservedWith', { business: bizDisplayName })}
                  </Text>
                  <Text variant="bodyMedium" style={styles.doneBody}>
                    {t('payments:deposit.securedBody')}
                  </Text>
                </>
              ) : (
                <>
                  <ActivityIndicator />
                  <Text variant="titleMedium" style={styles.doneTitle}>
                    {t('payments:deposit.finalizingTitle')}
                  </Text>
                  <Text
                    variant="bodySmall"
                    style={[styles.doneBody, { color: theme.colors.onSurfaceVariant }]}
                  >
                    {t('payments:deposit.finalizingBody')}
                  </Text>
                </>
              )}
              <Button mode="contained" style={styles.doneBtn} onPress={toBookings}>
                {t('payments:deposit.viewBookings')}
              </Button>
            </Card.Content>
          </Card>
        </ScrollView>
      ) : (
        <FormScreen ios="kav"
          contentContainerStyle={styles.scroll}
          header={
            <>
          {/* Status tabs, all on one row that slides sideways. Tap any
              reachable step: an earlier one to change a choice, a later one
              when everything before it is still filled in. */}
          <ScrollView
            ref={stepRow}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.tabsRow}
            contentContainerStyle={styles.tabs}
            onLayout={(e) => {
              stepRowWidth.current = e.nativeEvent.layout.width;
              showStepInRow(step, false);
            }}
            onContentSizeChange={(width) => {
              stepRowContent.current = width;
              showStepInRow(step, false);
            }}
          >
            {STEPS.map((label, i) => {
              const active = i === step;
              const complete = stepComplete[i] && !active;
              const reachable = canGoToStep(i);
              return (
                <View
                  key={label}
                  onLayout={(e) => {
                    stepSpots.current[i] = { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width };
                    if (active) showStepInRow(i, false);
                  }}
                >
                <Chip
                  compact
                  mode={active ? 'flat' : 'outlined'}
                  // A tick only on a step the client can go back to: a later
                  // step that is greyed out again (an earlier choice changed)
                  // shows none, even if its own boxes are still ticked.
                  icon={complete && reachable ? 'check' : undefined}
                  selected={active}
                  showSelectedCheck={false}
                  disabled={!reachable || busy}
                  onPress={() => goToStep(i)}
                  selectedColor={active ? theme.colors.onPrimary : undefined}
                  style={[styles.tab, active && { backgroundColor: theme.colors.primary }]}
                  textStyle={[styles.tabText, active ? { color: theme.colors.onPrimary, fontWeight: '700' } : null]}
                >
                  {t('book.stepLabel', { number: i + 1, label: t(`book.steps.${label}`) })}
                </Chip>
                </View>
              );
            })}
          </ScrollView>
            </>
          }
          footer={
          <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
            <Button mode="text" onPress={goBack} disabled={busy}>
              {step === 0 ? t('common:actions.cancel') : t('common:actions.back')}
            </Button>
            {/* With a deposit, Send has its own buttons (pay, or continue without). */}
            {step === SEND_STEP && depositApplies ? null : (
              <Button
                mode="contained"
                onPress={goNext}
                disabled={(step !== SEND_STEP && !canContinue) || busy}
                loading={step === SEND_STEP && requestBooking.isPending}
              >
                {step === SEND_STEP
                  ? t('book.send.sendRequest')
                  : step === CONFIRM_STEP
                    ? t('common:actions.continue')
                    : t('book.next')}
              </Button>
            )}
          </View>
          }
        >
            {/* -------------------------------------------------- STEP 1 */}
            {step === 0 ? (
              <>
                {/* Location stays quiet: only surfaced when there's a choice. */}
                {locations.length > 1 ? (
                  <View style={styles.locRow}>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {t('book.location')}
                    </Text>
                    <Menu
                      visible={locationMenu}
                      onDismiss={() => setLocationMenu(false)}
                      anchor={
                        <Button
                          compact
                          mode="text"
                          icon="map-marker"
                          onPress={() => setLocationMenu(true)}
                        >
                          {selectedLocation?.name ?? t('book.selectLocation')}
                        </Button>
                      }
                    >
                      {locations.map((l) => (
                        <Menu.Item
                          key={l.id}
                          title={l.name}
                          onPress={() => {
                            setLocationId(l.id);
                            setLocationMenu(false);
                          }}
                        />
                      ))}
                    </Menu>
                  </View>
                ) : null}

                {/* Provider-first entry: pick a barber to see only their services. */}
                {(allProviders.data?.length ?? 0) > 0 ? (
                  <View style={styles.filterBlock}>
                    <Text
                      variant="bodySmall"
                      style={{ color: theme.colors.onSurfaceVariant, marginBottom: 6 }}
                    >
                      {t('book.browseByBarber')}
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.filterRow}
                    >
                      <SelectableChip
                        selected={!serviceFilterProvider}
                        onPress={() => onChangeFilter(null)}
                        style={styles.filterChip}
                      >
                        {t('book.anyBarber')}
                      </SelectableChip>
                      {(allProviders.data ?? []).map((p) => (
                        <SelectableChip
                          key={p.id}
                          selected={serviceFilterProvider === p.id}
                          onPress={() => onChangeFilter(p.id)}
                          style={styles.filterChip}
                        >
                          {p.name}
                        </SelectableChip>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                <Text variant="titleMedium" style={styles.stepTitle}>
                  {t('book.serviceTitle')}
                </Text>
                {serviceFilterProvider && services.length === 0 ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {t('book.noServicesForBarber')}
                  </Text>
                ) : null}
                {services.map((s) => (
                  <ChoiceCard
                    key={s.id}
                    selected={s.id === serviceId}
                    title={s.name}
                    subtitle={
                      s.description
                        ? t('book.priceDurationDescription', {
                            price: f.price(s.price),
                            duration: f.duration(s.duration),
                            description: s.description,
                          })
                        : t('book.priceDuration', {
                            price: f.price(s.price),
                            duration: f.duration(s.duration),
                          })
                    }
                    onPress={() => {
                      setServiceId(s.id);
                      // Pre-select the filtered barber as provider; else pick in step 2.
                      const pre = serviceFilterProvider ?? null;
                      setProviderId(pre);
                      setWhen(null);
                      setValidationError(null);
                      // Auto-advance: a barber chosen via the filter already fixes
                      // the provider → skip straight to Time; otherwise → Provider.
                      setStep(pre ? 2 : 1);
                    }}
                  />
                ))}

              </>
            ) : null}

            {/* -------------------------------------------------- STEP 2 · Provider */}
            {step === 1 ? (
              <>
                <Text variant="titleMedium" style={styles.stepTitle}>
                  {t('book.providerTitle')}
                </Text>
                {selectedService ? (
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant, marginBottom: 12 }}
                  >
                    {t('book.forService', { service: selectedService.name })}
                  </Text>
                ) : null}
                {providers.length === 0 ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {t('book.noProviders')}
                  </Text>
                ) : (
                  <>
                    <ChoiceCard
                      selected={anyProvider}
                      title={t('book.anyAvailable')}
                      subtitle={t('book.anyAvailableSubtitle')}
                      leading={<Avatar.Icon size={40} icon="account-multiple" />}
                      onPress={() => {
                        setProviderId(ANY_PROVIDER_ID);
                        setWhen(null);
                        setValidationError(null);
                        setStep(2); // → Time
                      }}
                    />
                    {providers.map((p) => (
                      <ChoiceCard
                        key={p.id}
                        selected={p.id === providerId}
                        title={p.name}
                        leading={providerAvatar(p.avatar_path, p.name)}
                        onPress={() => {
                          setProviderId(p.id);
                          setWhen(null);
                          setValidationError(null);
                          setStep(2); // → Time
                        }}
                      />
                    ))}
                  </>
                )}
              </>
            ) : null}

            {/* -------------------------------------------------- STEP 3 · Time */}
            {step === 2 ? (
              <>
                <Text variant="titleMedium" style={styles.stepTitle}>
                  {t('book.timeTitle')}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 12 }}>
                  {selectedService?.name}
                  {anyProvider
                    ? ` · ${t('book.anyProvider')}`
                    : selectedProvider
                      ? ` · ${selectedProvider.name}`
                      : ''}
                </Text>
                <SlotPicker
                  businessId={businessId}
                  employeeId={anyProvider ? null : providerId}
                  anyProvider={anyProvider}
                  durationMinutes={selectedService?.duration}
                  serviceId={serviceId ?? undefined}
                  value={when}
                  onChange={(d) => {
                    setWhen(d);
                    // Auto-advance to Confirm once a time is chosen.
                    if (d) {
                      setValidationError(null);
                      setStep(3);
                    }
                  }}
                  minDate={new Date()}
                />
              </>
            ) : null}

            {/* -------------------------------------------------- STEP 4 · Confirm */}
            {step === 3 ? (
              <>
                <Text variant="titleMedium" style={styles.stepTitle}>
                  {t('book.confirmTitle')}
                </Text>

                {summaryCard(false)}

                {/* Notes are typed here, on Confirm. */}
                <TextInput
                  label={t('book.notesLabel')}
                  mode="outlined"
                  multiline
                  numberOfLines={3}
                  value={notes}
                  onChangeText={setNotes}
                  style={{ marginTop: 16 }}
                  placeholder={t('book.notesPlaceholder')}
                />

                <Text variant="bodySmall" style={[styles.explainer, { color: theme.colors.onSurfaceVariant }]}>
                  {t('book.requestExplainer')}
                </Text>

                {/* Order (Doug, hand test R2.34, 2026-12-17): what you MUST do
                    first and boldly (the agreement, then the deposit), the two
                    optional consents after it. */}
                {info?.policy && hasPolicy(info.policy) ? (
                  <Card style={[styles.review, styles.mustCard, { borderColor: theme.colors.primary }]} mode="outlined">
                    <Card.Content>
                      <View style={styles.policyHead}>
                        <Icon source="information-outline" size={18} color={theme.colors.primary} />
                        <Text variant="titleSmall" style={styles.headTitle}>
                          {t('book.policy.title')}
                        </Text>
                        <Tag label={t('book.requiredTag')} strong />
                      </View>
                      {info.policy.cancellation_window_hours ? (
                        <Text variant="bodySmall" style={styles.policyLine}>
                          {t('book.policy.window', { count: info.policy.cancellation_window_hours })}
                        </Text>
                      ) : null}
                      {info.policy.no_show_fee > 0 ? (
                        <Text variant="bodySmall" style={styles.policyLine}>
                          {t('book.policy.noShowFee', { amount: f.price(info.policy.no_show_fee) })}
                        </Text>
                      ) : null}
                      {info.policy.late_cancel_fee > 0 ? (
                        <Text variant="bodySmall" style={styles.policyLine}>
                          {t('book.policy.lateCancelFee', {
                            amount: f.price(info.policy.late_cancel_fee),
                          })}
                        </Text>
                      ) : null}
                      {info.policy.cancellation_policy ? (
                        <Text variant="bodySmall" style={styles.policyLine}>
                          {info.policy.cancellation_policy}
                        </Text>
                      ) : null}
                      <View
                        style={[
                          styles.ackBox,
                          {
                            backgroundColor: acknowledged
                              ? theme.colors.primaryContainer
                              : theme.colors.surfaceVariant,
                          },
                        ]}
                      >
                        <Checkbox.Item
                          label={t('book.policy.acknowledge')}
                          status={acknowledged ? 'checked' : 'unchecked'}
                          onPress={() => setAcknowledged((v) => !v)}
                          position="leading"
                          mode="android"
                          labelVariant="bodyMedium"
                          labelStyle={styles.ackLabel}
                          style={styles.ackItem}
                        />
                      </View>
                      {!acknowledged ? (
                        <Text variant="bodySmall" style={[styles.policyLine, { color: theme.colors.primary }]}>
                          {t('book.policy.tickToContinue')}
                        </Text>
                      ) : null}
                    </Card.Content>
                  </Card>
                ) : null}

                {depositApplies ? (
                  <Card style={[styles.review, styles.mustCard, { borderColor: theme.colors.primary }]} mode="outlined">
                    <Card.Content>
                      <View style={styles.policyHead}>
                        <Icon source="cash-lock" size={18} color={theme.colors.primary} />
                        <Text variant="titleSmall" style={styles.headTitle}>
                          {depositRequired ? t('book.deposit.titleRequired') : t('book.deposit.title')}
                        </Text>
                        {depositCents != null ? (
                          <Text variant="titleMedium" style={styles.depositAmount}>
                            {f.money(depositCents)}
                          </Text>
                        ) : null}
                      </View>
                      <Text variant="bodySmall" style={styles.policyLine}>
                        {depositCents != null
                          ? t(depositRequired ? 'book.deposit.requiredWithAmount' : 'book.deposit.optionalWithAmount', {
                              amount: f.money(depositCents),
                            })
                          : t(depositRequired ? 'book.deposit.required' : 'book.deposit.optional')}
                      </Text>
                    </Card.Content>
                  </Card>
                ) : null}

                {/* This shop's choices (0317): texts, email and where mirror
                    photos stand, in one fold so the step stays short. The
                    status line shows each one before it is opened. */}
                <Card style={styles.review} mode="outlined">
                  <Card.Content>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: prefsOpen }}
                      onPress={() => setPrefsOpen((v) => !v)}
                      style={styles.foldHead}
                    >
                      <Icon source="bell-outline" size={16} color={theme.colors.primary} />
                      <View style={styles.foldTitle}>
                        <Text variant="labelLarge" style={styles.headTitle}>
                          {t('book.prefs.title')}
                        </Text>
                        <View style={styles.statusRow}>
                          {textState !== 'hidden' ? (
                            <StatusLabel
                              on={textState === 'on'}
                              label={t(textState === 'on' ? 'book.prefs.textsOn' : 'book.prefs.textsOff')}
                            />
                          ) : null}
                          <StatusLabel
                            on={emailOn}
                            label={t(emailOn ? 'book.prefs.emailOn' : 'book.prefs.emailOff')}
                          />
                          {consentPrompt !== 'hidden' ? (
                            <StatusLabel
                              on={consentPrompt === 'already'}
                              label={t(
                                consentPrompt === 'already' ? 'book.prefs.photosOn' : 'book.prefs.photosOff',
                              )}
                            />
                          ) : null}
                        </View>
                      </View>
                      <Tag label={t('book.optionalTag')} />
                      <Icon
                        source={prefsOpen ? 'chevron-up' : 'chevron-down'}
                        size={20}
                        color={theme.colors.onSurfaceVariant}
                      />
                    </Pressable>

                    {prefsOpen ? (
                      <View style={styles.foldBody}>
                        {smsPrompt !== 'hidden' ? (
                          <>
                            {/* The box, the full disclosure and the Terms /
                                Privacy links stay together and readable before
                                the box is ticked: the carriers' opt-in
                                checklist (prompts/SMS_TELNYX_RUNBOOK.md §3).
                                The box is never pre-ticked for a shop the
                                client has not said yes to. */}
                            <Checkbox.Item
                              label={SMS_CONSENT_CHECKBOX_LABEL}
                              status={smsOptIn ? 'checked' : 'unchecked'}
                              onPress={() => setSmsChoice(!smsOptIn)}
                              position="leading"
                              mode="android"
                              labelStyle={{ textAlign: 'left' }}
                              style={{ paddingHorizontal: 0 }}
                            />
                            <Text variant="bodySmall" style={styles.policyLine}>
                              {smsPrompt === 'already'
                                ? t('book.prefs.textNoteAlready', { phone: smsStatus?.phone_e164 ?? '' })
                                : t('book.prefs.textNote')}
                            </Text>
                            <SmsStartNotice enabled={smsOptIn} />
                            {smsOptIn && smsNeedsPhone ? (
                              <TextInput
                                mode="outlined"
                                dense
                                label={t('book.sms.phoneLabel')}
                                value={smsPhone}
                                onChangeText={setSmsPhone}
                                keyboardType="phone-pad"
                                autoComplete="tel"
                                textContentType="telephoneNumber"
                                placeholder="(610) 555-0123"
                                error={smsPhone.trim().length > 0 && !toE164US(smsPhone)}
                                style={{ marginTop: 4 }}
                              />
                            ) : null}
                            {consentInEnglishOnly ? (
                              <Text variant="bodySmall" style={styles.policyLine}>
                                {t('inbox:sms.legalNote')}
                              </Text>
                            ) : null}
                            <Text
                              variant="bodySmall"
                              style={[styles.policyLine, { color: theme.colors.onSurfaceVariant }]}
                            >
                              {SMS_CONSENT_CTA}
                            </Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginLeft: -8 }}>
                              <Button
                                compact
                                mode="text"
                                onPress={() => router.push({ pathname: '/(app)/legal/[doc]', params: { doc: 'terms' } })}
                              >
                                {t('book.sms.terms')}
                              </Button>
                              <Button
                                compact
                                mode="text"
                                onPress={() => router.push({ pathname: '/(app)/legal/[doc]', params: { doc: 'privacy' } })}
                              >
                                {t('book.sms.privacy')}
                              </Button>
                            </View>
                            <Divider style={styles.foldDivider} />
                          </>
                        ) : null}

                        <Checkbox.Item
                          label={t('book.prefs.emailLabel')}
                          status={emailOn ? 'checked' : 'unchecked'}
                          onPress={() => setEmailChoice(!emailOn)}
                          position="leading"
                          mode="android"
                          labelStyle={{ textAlign: 'left' }}
                          style={{ paddingHorizontal: 0 }}
                        />
                        <Text variant="bodySmall" style={styles.policyLine}>
                          {t('book.prefs.emailNote')}
                        </Text>

                        {consentPrompt !== 'hidden' ? (
                          <>
                            <Divider style={styles.foldDivider} />
                            <View style={styles.policyHead}>
                              <Icon source="camera-account" size={16} color={theme.colors.primary} />
                              <Text variant="labelLarge" style={styles.headTitle}>
                                {t('book.photos.title')}
                              </Text>
                            </View>
                            <Text variant="bodySmall" style={styles.policyLine}>
                              {consentPrompt === 'already'
                                ? t('book.photos.already')
                                : shopPref?.photos_asked_at
                                  ? t('book.prefs.photosDeclined')
                                  : t('book.prefs.photosAskAfter')}
                            </Text>
                            {salonTrains ? (
                              <Text variant="bodySmall" style={styles.policyLine}>
                                {t('book.photos.training')}
                              </Text>
                            ) : null}
                          </>
                        ) : null}
                      </View>
                    ) : null}
                  </Card.Content>
                </Card>
              </>
            ) : null}

            {/* -------------------------------------------------- STEP 5 */}
            {step === SEND_STEP ? (
              <>
                <Text variant="titleMedium" style={styles.stepTitle}>
                  {t('book.send.title')}
                </Text>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('book.send.nothingSentYet', { business: bizDisplayName })}
                </Text>

                {summaryCard(true)}

                {depositApplies ? (
                  <>
                    <Card
                      style={[styles.review, styles.mustCard, { borderColor: theme.colors.primary }]}
                      mode="outlined"
                    >
                      <Card.Content>
                        <Text variant="titleMedium" style={styles.depositHeading}>
                          {depositRequired
                            ? t('payments:deposit.headingRequired')
                            : t('payments:deposit.headingSecure')}
                        </Text>
                        {depositCents != null ? (
                          <>
                            <Divider style={styles.depositDivider} />
                            <View style={styles.lineRow}>
                              <Text variant="titleMedium" style={styles.depositHeading}>
                                {t('payments:labels.deposit')}
                              </Text>
                              <Text variant="titleMedium" style={styles.depositHeading}>
                                {f.money(depositCents)}
                              </Text>
                            </View>
                            {depositFeeCents > 0 && depositQuote.data ? (
                              <>
                                <View style={styles.lineRow}>
                                  <Text variant="bodyMedium">{t('payments:labels.serviceFee')}</Text>
                                  <Text variant="bodyMedium">{f.money(depositFeeCents)}</Text>
                                </View>
                                <View style={styles.lineRow}>
                                  <Text variant="titleMedium" style={styles.depositHeading}>
                                    {t('payments:labels.total')}
                                  </Text>
                                  <Text variant="titleMedium" style={styles.depositHeading}>
                                    {f.money(depositQuote.data.amountCents)}
                                  </Text>
                                </View>
                              </>
                            ) : null}
                          </>
                        ) : null}
                        {depositRequired ? (
                          <Text variant="bodyMedium" style={styles.unpaidNote}>
                            {t('book.send.unpaidNote')}
                          </Text>
                        ) : null}
                        <Text
                          variant="bodySmall"
                          style={[styles.depositNote, { color: theme.colors.onSurfaceVariant }]}
                        >
                          {t('payments:deposit.appliedNote')}
                        </Text>
                        {depositFeeCents > 0 || fullFeeCents > 0 ? (
                          <Text
                            variant="bodySmall"
                            style={[styles.depositNoteTight, { color: theme.colors.onSurfaceVariant }]}
                          >
                            {t('payments:pay.serviceFeeNote')}
                          </Text>
                        ) : null}
                        {forfeitCancel !== undefined || forfeitNoShow !== undefined ? (
                          <Text
                            variant="bodySmall"
                            style={[styles.depositNoteTight, { color: theme.colors.onSurfaceVariant }]}
                          >
                            {forfeitCancel && forfeitNoShow
                              ? t('payments:deposit.forfeitBoth')
                              : forfeitCancel
                                ? t('payments:deposit.forfeitCancel')
                                : forfeitNoShow
                                  ? t('payments:deposit.forfeitNoShow')
                                  : t('payments:deposit.refundedOnCancel')}
                          </Text>
                        ) : null}
                      </Card.Content>
                    </Card>

                    {!nativeAvailable ? (
                      <Banner visible icon="cellphone-arrow-down" style={styles.payBanner}>
                        {t('payments:deposit.nativeMissing')}
                      </Banner>
                    ) : null}

                    <Button
                      mode="contained"
                      icon="credit-card-outline"
                      style={styles.payBtn}
                      loading={paying || processing}
                      disabled={busy || !nativeAvailable || depositQuote.isFetching}
                      onPress={() => onPay('deposit')}
                    >
                      {depositQuote.data && depositFeeCents > 0
                        ? t('payments:deposit.payDepositAmount', { amount: f.money(depositQuote.data.amountCents) })
                        : depositCents != null
                          ? t('payments:deposit.payDepositAmount', { amount: f.money(depositCents) })
                          : t('payments:deposit.payDeposit')}
                    </Button>
                    {canPrepayFull ? (
                      // Not a Paper Button: its label is one line and cut
                      // the amount off ("… ($47.03 with the Ser…"). This wraps.
                      <WrappingTextButton
                        style={styles.secondaryBtn}
                        disabled={busy || !nativeAvailable || fullQuote.isFetching}
                        onPress={() => onPay('full')}
                      >
                        {fullQuote.data && fullFeeCents > 0
                          ? t('payments:deposit.prepayFullWithFee', { amount: f.money(fullQuote.data.amountCents) })
                          : t('payments:deposit.prepayFull')}
                      </WrappingTextButton>
                    ) : null}
                    <Button
                      mode="outlined"
                      style={styles.secondaryBtn}
                      loading={requestBooking.isPending}
                      disabled={busy}
                      onPress={onSend}
                    >
                      {t('book.send.continueWithoutPaying')}
                    </Button>
                  </>
                ) : null}
              </>
            ) : null}

            {validationError ? (
              <Text variant="bodySmall" style={{ color: theme.colors.error, marginTop: 12 }}>
                {validationError}
              </Text>
            ) : null}
        </FormScreen>
      )}

      <Snackbar visible={!!feedback} onDismiss={() => setFeedback(null)} duration={4000}>
        {feedback ?? ''}
      </Snackbar>

      {/* Mirror photos, asked once per shop after a booking there (0317). It
          closes only by an answer, so the question is never lost by a stray
          tap. The sentence is the recorded consent wording, word for word
          (PHOTO_CONSENT_VERSION). */}
      <Portal>
        <Dialog visible={!!photoAsk && focused} dismissable={false}>
          <Dialog.Icon icon="camera-account" />
          <Dialog.Title style={styles.askTitle}>{t('book.photoAsk.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('book.photoAsk.body', { business: bizDisplayName })}</Text>
            {consentInEnglishOnly ? (
              <Text variant="bodySmall" style={styles.askLine}>
                {t('photos:consent.legalNote')}
              </Text>
            ) : null}
            <Text variant="bodyMedium" style={[styles.askLine, styles.askSentence]}>
              {photoConsentSentence(bizName)}
            </Text>
            {salonTrains ? (
              <Text variant="bodySmall" style={styles.askLine}>
                {t('book.photos.training')}
              </Text>
            ) : null}
            <Text variant="bodySmall" style={[styles.askLine, { color: theme.colors.onSurfaceVariant }]}>
              {t('book.photoAsk.changeLater')}
            </Text>
            <Button
              compact
              mode="text"
              onPress={() => router.push({ pathname: '/(app)/legal/[doc]', params: { doc: 'privacy' } })}
              style={{ alignSelf: 'flex-start', marginLeft: -8 }}
            >
              {t('book.photos.howHandled')}
            </Button>
          </Dialog.Content>
          <Dialog.Actions>
            <Button disabled={photoAskBusy} onPress={() => answerPhotoAsk(false)}>
              {t('book.photoAsk.notNow')}
            </Button>
            <Button
              mode="contained"
              loading={photoAskBusy}
              disabled={photoAskBusy}
              onPress={() => answerPhotoAsk(true)}
            >
              {t('book.photoAsk.allow')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

// One entry of the fold's status line: green when on, orange when off.
function StatusLabel({ on, label }: { on: boolean; label: string }) {
  const theme = useTheme();
  const color = on ? (theme.dark ? '#81c784' : '#2e7d32') : theme.dark ? '#ffb74d' : '#e65100';
  return (
    <View style={styles.statusItem}>
      <Icon source={on ? 'check-circle' : 'minus-circle-outline'} size={14} color={color} />
      <Text variant="labelMedium" style={{ color }}>
        {label}
      </Text>
    </View>
  );
}

// "Required" / "Optional" beside a section title on the Confirm step.
function Tag({ label, strong = false }: { label: string; strong?: boolean }) {
  const theme = useTheme();
  return (
    <Text
      variant="labelSmall"
      style={[
        styles.tag,
        strong
          ? { backgroundColor: theme.colors.primary, color: theme.colors.onPrimary }
          : { backgroundColor: theme.colors.surfaceVariant, color: theme.colors.onSurfaceVariant },
      ]}
    >
      {label}
    </Text>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.summaryRow}>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, width: 84 }}>
        {label}
      </Text>
      <Text variant="bodyMedium" style={{ flex: 1, fontWeight: '500' }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // A sideways ScrollView grows to fill its parent unless told not to, and it
  // shrinks too: on iPhone the page under it is a ScrollView as tall as its
  // own content, so on a long step (Confirm) the row was squeezed and the
  // step names were cut through. It keeps its own height.
  tabsRow: { flexGrow: 0, flexShrink: 0 },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 2,
  },
  tab: { marginVertical: 2 },
  tabText: { fontSize: 12 },
  scroll: { padding: 16, paddingBottom: 24 },
  stepTitle: { fontWeight: '700', marginBottom: 12 },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  filterBlock: { marginBottom: 12 },
  filterRow: { gap: 8, paddingRight: 8 },
  filterChip: { marginRight: 0 },
  choice: { marginBottom: 8 },
  choiceRow: { flexDirection: 'row', alignItems: 'center' },
  choiceLeading: { marginRight: 12 },
  review: { marginTop: 16 },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  policyHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  policyLine: { marginTop: 2 },
  ackItem: { paddingHorizontal: 4, paddingVertical: 4 },
  ackBox: { borderRadius: 12, marginTop: 10 },
  ackLabel: { textAlign: 'left', fontWeight: '700' },
  explainer: { marginTop: 12 },
  mustCard: { borderWidth: 2 },
  headTitle: { flex: 1, fontWeight: '700' },
  depositAmount: { fontWeight: '700' },
  depositHeading: { fontWeight: '700' },
  depositDivider: { marginVertical: 12 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between' },
  unpaidNote: { marginTop: 12, fontWeight: '700' },
  depositNote: { marginTop: 12 },
  depositNoteTight: { marginTop: 6 },
  payBanner: { marginTop: 12 },
  payBtn: { marginTop: 16 },
  secondaryBtn: { marginTop: 8 },
  doneContent: { alignItems: 'center', paddingVertical: 16 },
  paidBadgeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  paidBadge: { backgroundColor: '#2e7d32' },
  paidLabel: { color: '#2e7d32', fontWeight: '700', marginLeft: 6 },
  // Full width (alignSelf 'stretch'): a bold centred line sized to its own
  // words lost its last word on Android (see pay/[requestId].tsx).
  doneTitle: { alignSelf: 'stretch', fontWeight: '700', marginTop: 12, textAlign: 'center' },
  centerTitle: { alignSelf: 'stretch', fontWeight: '700', textAlign: 'center' },
  doneBody: { marginTop: 6, textAlign: 'center' },
  doneBtn: { marginTop: 16 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  foldTitle: { flex: 1, gap: 4 },
  foldBody: { marginTop: 8 },
  foldDivider: { marginVertical: 10 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
  statusItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  askTitle: { textAlign: 'center' },
  askLine: { marginTop: 10 },
  askSentence: { fontWeight: '600' },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
});

// This route is a hidden tab, so it stays mounted after it is left and its
// form state outlives the visit. After a booking was sent, the next visit to
// the same shop opened with that booking's service, provider, time and notes
// still filled in (R2 hand test, 2026-12-14); another shop inherited them too.
//
// The form is one instance per (shop, preselected service, round):
//   * a booking that was sent bumps the round, so the form starts empty;
//   * another shop, or arriving with another service preselected (a service
//     tapped on the shop page, "Book again"), starts a new form;
//   * backing out of an unfinished booking and returning the same way keeps
//     what was picked and typed.
function BookRoute() {
  const { businessId, serviceId } = useLocalSearchParams<{ businessId: string; serviceId?: string }>();
  const [round, setRound] = useState(0);
  const onBooked = useCallback(() => setRound((r) => r + 1), []);
  return <BookScreen key={`${businessId}|${serviceId ?? ''}|${round}`} onBooked={onBooked} />;
}

export default withScreenErrorBoundary(BookRoute);
