import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Chip,
  IconButton,
  Menu,
  SegmentedButtons,
  Snackbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { router } from 'expo-router';
import { isBefore, parseISO, startOfDay } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { ReviewSheet } from '@/components/ReviewSheet';
import { NotificationBell } from '@/components/NotificationBell';
import { useManualRefresh } from '@/hooks/use-manual-refresh';
import {
  BookingRequestStatus,
  MyBookingRequest,
  useCancelBookingRequest,
  useClientCheckIn,
  useBusinessesTakingPayments,
  useMyBookingRequests,
  useMyDepositsDue,
  useRescheduleBookingRequest,
} from '@/lib/booking';
import {
  isAppointmentDayReached,
  isBookingAhead,
  isBookingUpcoming,
  sortBookingRows,
} from '@/lib/bookingLogic';
import { useMyWalkInRequests, type MyWalkInRequest, type WalkInStatus } from '@/lib/walkIn';
import { isWalkInUpcoming, walkInWhenMs } from '@/lib/walkInLogic';
import { useFormat } from '@/lib/format';
import { CHIP_TINT, withAlpha } from '@/lib/colorAlpha';

// Labels come from booking:myBookings.status.<STATUS>.
const STATUS_COLOR: Record<BookingRequestStatus, string> = {
  PENDING: '#1976d2',
  CONFIRMED: '#2e7d32',
  DECLINED: '#c62828',
  CANCELLED: '#9e9e9e',
};

// Labels come from booking:myBookings.walkIn.status.<STATUS>.
const WALK_IN_STATUS_COLOR: Record<WalkInStatus, string> = {
  PENDING: '#1976d2',
  ACCEPTED: '#2e7d32',
  DECLINED: '#c62828',
  CANCELLED: '#9e9e9e',
  EXPIRED: '#9e9e9e',
};

type Segment = 'upcoming' | 'past' | 'all';

// The list mixes bookings with walk-in requests (0244), newest time first.
type Row =
  // `upcoming` = which tab the row sits under. `live` = still going to happen,
  // which is what the number on the Upcoming tab counts: a cancelled visit
  // whose day is still ahead is listed under Upcoming but is not live.
  | { kind: 'booking'; key: string; at: number; upcoming: boolean; live: boolean; booking: MyBookingRequest }
  | { kind: 'walkIn'; key: string; at: number; upcoming: boolean; live: boolean; walkIn: MyWalkInRequest };

// A booking is live while it's requested/confirmed and its effective time is
// today or later. Which tab it sits under is isBookingAhead's question (a
// cancelled visit stays under Upcoming until its day has passed). Pure logic
// lives in lib/bookingLogic (tested).
const isUpcoming = (item: MyBookingRequest): boolean => isBookingUpcoming(item, Date.now());

function MyBookingsScreen() {
  const theme = useTheme();
  const { t } = useTranslation(['booking', 'common']);
  const f = useFormat();
  const { data, isLoading, error, refetch } = useMyBookingRequests();
  const takingPayments = useBusinessesTakingPayments((data ?? []).map((b) => b.business_id));
  // Walk-ins ride along: if their read fails the bookings list still shows.
  const { data: walkIns, refetch: refetchWalkIns } = useMyWalkInRequests({ poll: true });
  const depositsDue = useMyDepositsDue();
  const refetchDeposits = depositsDue.refetch;
  const refetchAll = useCallback(
    () => Promise.all([refetch(), refetchWalkIns(), refetchDeposits()]),
    [refetch, refetchWalkIns, refetchDeposits],
  );
  const { refreshing, onRefresh } = useManualRefresh(refetchAll);
  const cancel = useCancelBookingRequest();
  const reschedule = useRescheduleBookingRequest();
  const checkInClient = useClientCheckIn();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState<MyBookingRequest | null>(null);
  const [reviewing, setReviewing] = useState<MyBookingRequest | null>(null);
  const [segment, setSegment] = useState<Segment>('upcoming');
  // Which card's overflow menu is open (FlatList shares one render path).
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const { upcomingCount, list } = useMemo(() => {
    const now = Date.now();
    // A walk-in the shop accepted has an appointment, and that appointment is
    // in the bookings list with its real outcome (0299): show the visit once.
    const listedVisits = new Set((data ?? []).map((b) => b.appointment_id).filter(Boolean));
    const all: Row[] = [
      ...(data ?? []).map(
        (b): Row => ({
          kind: 'booking',
          key: b.id,
          at: new Date(b.confirmed_start ?? b.requested_start).getTime(),
          upcoming: isBookingAhead(b, now),
          live: isUpcoming(b),
          booking: b,
        }),
      ),
      ...(walkIns ?? [])
        .filter((w) => !w.appointment_id || !listedVisits.has(w.appointment_id))
        .map(
        (w): Row => ({
          kind: 'walkIn',
          key: `walk-in:${w.id}`,
          at: walkInWhenMs(w),
          upcoming: isWalkInUpcoming(w, now),
          live: isWalkInUpcoming(w, now),
          walkIn: w,
        }),
      ),
    ];
    const shown =
      segment === 'upcoming'
        ? all.filter((r) => r.upcoming)
        : segment === 'past'
          ? all.filter((r) => !r.upcoming)
          : all;
    // Upcoming soonest first; Past and All latest first.
    return {
      upcomingCount: all.filter((r) => r.live).length,
      list: sortBookingRows(shown, segment),
    };
  }, [data, walkIns, segment]);

  const onCheckIn = async (id: string) => {
    try {
      await checkInClient.mutateAsync(id);
      setFeedback(t('myBookings.feedback.checkedIn'));
    } catch (err: any) {
      setFeedback(err?.message ?? t('myBookings.feedback.checkInFailed'));
    }
  };

  const onCancel = async (id: string) => {
    try {
      const res = await cancel.mutateAsync(id);
      // Inside the shop's cancellation window nothing is cancelled: the shop
      // is told the client wants to cancel, and decides.
      const business = res.business_name ?? t('myBookings.feedback.theBusiness');
      setFeedback(
        res.result === 'requested'
          ? t('myBookings.feedback.cancelRequested', { business })
          : res.result === 'already_requested'
            ? t('myBookings.feedback.cancelAlreadyRequested', { business })
            : t('myBookings.feedback.cancelled'),
      );
    } catch (err: any) {
      setFeedback(err?.message ?? t('myBookings.feedback.cancelFailed'));
    }
  };

  const onConfirmReschedule = async (start: Date) => {
    if (!rescheduling) return;
    try {
      await reschedule.mutateAsync({ requestId: rescheduling.id, start });
      setRescheduling(null);
      setFeedback(t('myBookings.feedback.rescheduled'));
    } catch (err: any) {
      setFeedback(err?.message ?? t('myBookings.feedback.rescheduleFailed'));
    }
  };

  // The shop's name on any card opens that shop's page.
  const openBusiness = (businessId: string, name: string) =>
    router.push({ pathname: '/(app)/business/[businessId]', params: { businessId, name } });

  const bookAgain = (item: MyBookingRequest) =>
    router.push({
      pathname: '/(app)/book/[businessId]',
      params: {
        businessId: item.business_id,
        name: item.business_name,
        // Preselect the same service so they land straight on the provider step.
        ...(item.service_id ? { serviceId: item.service_id } : {}),
      },
    });

  // A required deposit that was not paid when the request was sent (0305).
  const goDeposit = (item: MyBookingRequest, cents: number) =>
    router.push({
      pathname: '/(app)/pay/deposit/[requestId]',
      params: {
        requestId: item.id,
        businessId: item.business_id,
        businessName: item.business_name,
        ...(item.service_name ? { serviceName: item.service_name } : {}),
        amountCents: String(cents),
        required: '1',
      },
    });

  const goPay = (item: MyBookingRequest) =>
    router.push({
      pathname: '/(app)/pay/[requestId]',
      params: {
        requestId: item.id,
        businessName: item.business_name,
        ...(item.service_name ? { serviceName: item.service_name } : {}),
        // Pass the provider through so the paid landing can greet by name +
        // avatar without another round-trip.
        ...(item.employee_id ? { employeeId: item.employee_id } : {}),
        ...(item.employee_name ? { employeeName: item.employee_name } : {}),
      },
    });

  const openWalkIn = (w: MyWalkInRequest) =>
    router.push({
      pathname: '/(app)/walk-in/[businessId]',
      params: { businessId: w.business_id, name: w.business_name, requestId: w.id },
    });

  // A walk-in request: labelled as one, tappable through to its status view.
  const renderWalkIn = (w: MyWalkInRequest) => {
    const color = WALK_IN_STATUS_COLOR[w.status];
    const whenLine =
      w.status === 'ACCEPTED' && w.appointment_start
        ? t('myBookings.walkIn.when.accepted', { when: f.date(w.appointment_start, 'weekdayDateTime') })
        : t('myBookings.walkIn.when.requested', { when: f.date(w.created_at, 'weekdayDateTime') });
    return (
      <Card style={styles.card} onPress={() => openWalkIn(w)}>
        <Card.Content style={styles.cardContent}>
          <View style={styles.headerRow}>
            <Text
              variant="titleSmall"
              style={[styles.walkInTitle, { color: theme.colors.primary }]}
              numberOfLines={1}
              accessibilityRole="link"
              onPress={() => openBusiness(w.business_id, w.business_name)}
            >
              {w.business_name} ›
            </Text>
            <Chip compact icon="walk" textStyle={styles.walkInChipText}>
              {t('myBookings.walkIn.label')}
            </Chip>
            <Chip compact textStyle={{ color, fontSize: 12 }} style={{ backgroundColor: withAlpha(color, CHIP_TINT) }}>
              {t(`myBookings.walkIn.status.${w.status}`)}
            </Chip>
          </View>
          <Text variant="bodyMedium" style={styles.walkInLine} numberOfLines={1}>
            {w.service_name}
          </Text>
          <Text
            variant="bodySmall"
            style={[styles.walkInLine, { color: theme.colors.onSurfaceVariant }]}
            numberOfLines={1}
          >
            {w.provider_name ? t('myBookings.withProvider', { name: w.provider_name }) : t('walkIn.anyBarber')}
          </Text>
          <Text variant="bodySmall" style={[styles.walkInLine, { color: theme.colors.onSurfaceVariant }]}>
            {whenLine}
          </Text>
        </Card.Content>
      </Card>
    );
  };

  const renderItem = ({ item: row }: { item: Row }) => {
    if (row.kind === 'walkIn') return renderWalkIn(row.walkIn);
    const item = row.booking;
    const when = item.confirmed_start ?? item.requested_start;
    const whenMs = new Date(when).getTime();
    // Use the SAME calendar-day boundary as isUpcoming() so a booking earlier
    // today stays "live" here (and in the Upcoming tab) instead of flipping to
    // "Completed" mid-day. canCheckIn keeps its exact-time window below.
    const isPastDay = isBefore(parseISO(when), startOfDay(new Date()));
    const live = item.status === 'PENDING' || item.status === 'CONFIRMED';
    // Only a still-live booking on today-or-later can be rescheduled or cancelled,
    // and not one that has already started or finished (known for visits the
    // shop booked, 0299: a walk-in is often over the same day).
    const manageable = live && !isPastDay && !item.stage;
    // A confirmed booking on a past day actually happened — it can't be
    // rescheduled/cancelled, only reviewed or re-booked. So did one the shop
    // has marked completed.
    const attended = item.status === 'CONFIRMED' && (isPastDay || item.stage === 'completed');
    // Reviewable: an attended booking with a barber. submit_review enforces
    // COMPLETED server-side.
    const reviewable = attended && !!item.employee_id;
    // Offer self-check-in for a confirmed booking from 12 hours before it,
    // but not before its own day (0301), until its time is over. After that
    // only the barber can start it (client_check_in refuses too, 0263).
    const endMs = item.confirmed_end
      ? new Date(item.confirmed_end).getTime()
      : whenMs + (item.duration ?? 0) * 60_000;
    const canCheckIn =
      item.status === 'CONFIRMED' &&
      !item.stage &&
      !item.checked_in_at &&
      whenMs <= Date.now() + 12 * 3_600_000 &&
      isAppointmentDayReached(whenMs, Date.now()) &&
      Date.now() <= endMs;
    // Paid: a full payment exists for this booking's appointment (from the RPC,
    // single source of truth — migration 0068).
    const paid = item.paid;
    // Payable: a confirmed booking with an assigned barber + service (the client
    // pay path requires both server-side), not already paid. Covers pay-ahead and
    // pay-after; the pay screen resolves the appointment + shows a receipt too.
    // Also hidden when the shop has no payment account yet (seed shops, or one
    // still onboarding) — the client pays at the shop instead (0281).
    const payable =
      item.status === 'CONFIRMED' &&
      !!item.employee_id &&
      !!item.service_id &&
      !paid &&
      !!takingPayments.data?.has(item.business_id);

    // Display status: an attended booking reads as "Completed", not "Confirmed".
    const display = item.no_show
      ? { label: t('myBookings.status.NO_SHOW'), color: '#c62828' }
      : attended
      ? { label: t('myBookings.status.COMPLETED'), color: '#2e7d32' }
      : { label: t(`myBookings.status.${item.status}`), color: STATUS_COLOR[item.status] };
    const whenText = f.date(when, 'weekdayDateTime');
    const whenLine = attended
      ? t('myBookings.when.completed', { when: whenText })
      : item.status === 'CONFIRMED'
        ? t('myBookings.when.confirmedFor', { when: whenText })
        : item.status === 'PENDING' && isPastDay
          ? t('myBookings.when.wasRequestedFor', { when: whenText })
          : item.status === 'PENDING'
            ? t('myBookings.when.requestedFor', { when: whenText })
            : whenText; // declined / cancelled — chip already says it

    // A required deposit is still owed: the request is not confirmed until
    // it is paid (0305).
    const depositCents =
      item.status === 'PENDING' && !isPastDay ? depositsDue.data?.get(item.id) : undefined;

    // Inline row only renders when there's a time-sensitive action to show, so a
    // plain booking card stays short.
    const showInline =
      paid || payable || canCheckIn || !!item.checked_in_at || depositCents != null;

    return (
      <Card style={styles.card}>
        <Card.Content style={styles.cardContent}>
          <View style={styles.headerRow}>
            <Text
              variant="titleSmall"
              style={{ fontWeight: '700', flex: 1, color: theme.colors.primary }}
              numberOfLines={1}
              accessibilityRole="link"
              onPress={() => openBusiness(item.business_id, item.business_name)}
            >
              {item.business_name} ›
            </Text>
            {item.walk_in ? (
              <Chip compact icon="walk" textStyle={styles.walkInChipText}>
                {t('myBookings.walkIn.label')}
              </Chip>
            ) : null}
            <Chip
              compact
              textStyle={{ color: display.color, fontSize: 12 }}
              style={{ backgroundColor: withAlpha(display.color, CHIP_TINT) }}
            >
              {display.label}
            </Chip>
            <Menu
              visible={menuFor === item.id}
              onDismiss={() => setMenuFor(null)}
              anchor={
                <IconButton
                  icon="dots-vertical"
                  size={20}
                  style={styles.menuBtn}
                  onPress={() => setMenuFor(item.id)}
                  accessibilityLabel={t('myBookings.options')}
                />
              }
            >
              {manageable ? (
                <>
                  <Menu.Item
                    leadingIcon="calendar-clock"
                    title={t('myBookings.reschedule')}
                    onPress={() => {
                      setMenuFor(null);
                      setRescheduling(item);
                    }}
                  />
                  <Menu.Item
                    leadingIcon="close-circle-outline"
                    title={t('myBookings.cancelBooking')}
                    onPress={() => {
                      setMenuFor(null);
                      onCancel(item.id);
                    }}
                  />
                </>
              ) : (
                <>
                  {reviewable ? (
                    <Menu.Item
                      leadingIcon="star-outline"
                      title={t('myBookings.leaveReview')}
                      onPress={() => {
                        setMenuFor(null);
                        setReviewing(item);
                      }}
                    />
                  ) : null}
                  <Menu.Item
                    leadingIcon="repeat"
                    title={t('myBookings.bookAgain')}
                    onPress={() => {
                      setMenuFor(null);
                      bookAgain(item);
                    }}
                  />
                </>
              )}
            </Menu>
          </View>

          <Text variant="bodyMedium" style={{ marginTop: 2 }} numberOfLines={1}>
            {item.service_name ?? t('myBookings.appointment')}
            {item.location_name ? ` · ${item.location_name}` : ''}
          </Text>
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
            numberOfLines={1}
          >
            {item.employee_name
              ? t('myBookings.withProvider', { name: item.employee_name })
              : t('myBookings.anyProvider')}
          </Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
            {whenLine}
          </Text>
          {item.notes ? (
            <Text
              variant="bodySmall"
              style={{ marginTop: 4, fontStyle: 'italic' }}
              numberOfLines={1}
            >
              “{item.notes}”
            </Text>
          ) : null}

          {depositCents != null ? (
            <Text variant="bodySmall" style={{ marginTop: 4, color: theme.colors.error }}>
              {t('myBookings.depositDue')}
            </Text>
          ) : null}

          {showInline ? (
            <View style={styles.inlineActions}>
              {item.checked_in_at ? (
                <Chip compact icon="check" style={styles.chip}>
                  {t('myBookings.checkedIn')}
                </Chip>
              ) : canCheckIn ? (
                <Button
                  mode="contained-tonal"
                  compact
                  icon="map-marker-check"
                  loading={checkInClient.isPending}
                  onPress={() => onCheckIn(item.id)}
                >
                  {t('myBookings.imHere')}
                </Button>
              ) : null}
              {paid ? (
                <Chip compact icon="check-circle" style={[styles.chip, styles.paidChip]}>
                  {t('myBookings.paid')}
                </Chip>
              ) : payable ? (
                <Button mode="contained" compact icon="credit-card-outline" onPress={() => goPay(item)}>
                  {t('myBookings.payNow')}
                </Button>
              ) : depositCents != null ? (
                <Button
                  mode="contained"
                  compact
                  icon="credit-card-outline"
                  onPress={() => goDeposit(item, depositCents)}
                >
                  {t('myBookings.payDeposit', { amount: f.money(depositCents) })}
                </Button>
              ) : null}
            </View>
          ) : null}
        </Card.Content>
      </Card>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Appbar.Header mode="small" elevated>
        <NotificationBell />
        <Appbar.Content title={t('myBookings.title')} />
      </Appbar.Header>

      <View style={styles.segmentWrap}>
        <SegmentedButtons
          value={segment}
          onValueChange={(v) => setSegment(v as Segment)}
          density="small"
          // No icons, and the first tab is wider: with an icon and a count,
          // "Upcoming (2)" did not fit a third of an iPhone's width and showed
          // as "Upcoming…" (hand test, 2026-12-17).
          buttons={[
            {
              value: 'upcoming',
              label:
                upcomingCount > 0
                  ? t('myBookings.segments.upcomingWithCount', { n: upcomingCount })
                  : t('myBookings.segments.upcoming'),
              style: styles.segmentWide,
              labelStyle: styles.segmentLabel,
            },
            {
              value: 'past',
              label: t('myBookings.segments.past'),
              style: styles.segment,
              labelStyle: styles.segmentLabel,
            },
            {
              value: 'all',
              label: t('myBookings.segments.all'),
              style: styles.segment,
              labelStyle: styles.segmentLabel,
            },
          ]}
        />
      </View>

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
      ) : (
        <FlatList
          data={list}
          keyExtractor={(r) => r.key}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {segment === 'past'
                  ? t('myBookings.empty.past')
                  : segment === 'upcoming'
                    ? t('myBookings.empty.upcoming')
                    : t('myBookings.empty.all')}
              </Text>
              {segment !== 'past' && (
                <Button
                  mode="contained"
                  style={{ marginTop: 16 }}
                  icon="storefront-outline"
                  onPress={() => router.push('/(app)/discover')}
                >
                  {t('myBookings.findBusiness')}
                </Button>
              )}
            </View>
          }
        />
      )}

      <RescheduleSheet
        visible={!!rescheduling}
        businessId={rescheduling?.business_id}
        employeeId={rescheduling?.employee_id}
        anyProvider={!rescheduling?.employee_id}
        durationMinutes={rescheduling?.duration}
        // A confirmed booking has an appointment on the calendar: ask for the
        // times that visit can move to, so its own slot is not counted as busy
        // (0304). A request still waiting on the shop has none.
        rescheduleId={
          rescheduling && (rescheduling.appointment_id || rescheduling.status === 'CONFIRMED')
            ? rescheduling.id
            : undefined
        }
        currentStart={rescheduling?.confirmed_start ?? rescheduling?.requested_start}
        submitting={reschedule.isPending}
        onDismiss={() => setRescheduling(null)}
        onConfirm={onConfirmReschedule}
      />

      <ReviewSheet
        booking={reviewing}
        onClose={() => setReviewing(null)}
        onDone={(m) => setFeedback(m)}
      />

      <Snackbar visible={!!feedback} onDismiss={() => setFeedback(null)} duration={3000}>
        {feedback ?? ''}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  segmentWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  segment: { flex: 1, minWidth: 0 },
  segmentWide: { flex: 1.6, minWidth: 0 },
  // The label may use Paper's 16pt side padding.
  segmentLabel: { letterSpacing: 0, marginHorizontal: -10 },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  card: { marginBottom: 0 },
  cardContent: { paddingVertical: 10 },
  walkInTitle: { fontWeight: '700', flex: 1 },
  walkInChipText: { fontSize: 12 },
  walkInLine: { marginTop: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  menuBtn: { margin: 0, marginRight: -8, marginVertical: -6 },
  inlineActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  chip: { alignSelf: 'center' },
  paidChip: { backgroundColor: '#2e7d3222' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
});

export default withScreenErrorBoundary(MyBookingsScreen);
