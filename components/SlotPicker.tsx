import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  SegmentedButtons,
  Surface,
  Text,
  useTheme,
} from 'react-native-paper';
import { format, parseISO } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { useFormat } from '@/lib/format';
import {
  useAvailableDays,
  useAvailableDaysAny,
  useAvailableSlots,
  useAvailableSlotsAny,
  useRescheduleDays,
  useRescheduleSlots,
} from '@/lib/schedules';

// How far ahead we offer days. Matches the RPC's default window.
const LOOKAHEAD_DAYS = 30;

// Date + available-slot picker driven by a provider's weekly schedule (minus
// already-booked time). Instead of a free calendar where the user can land on a
// day off and see nothing, we show a horizontal strip of ONLY the upcoming days
// that actually have an open slot, auto-select the first, then show that day's
// times. Changing the day clears the current time selection (onChange(null)).
export function SlotPicker({
  businessId,
  employeeId,
  anyProvider = false,
  durationMinutes,
  serviceId,
  rescheduleId,
  value,
  onChange,
  minDate,
}: {
  businessId?: string;
  employeeId?: string | null;
  /** When true, offer slots free for ANY provider (union), ignoring employeeId. */
  anyProvider?: boolean;
  durationMinutes?: number;
  /** Filters the ANY-provider union to providers who can do this service (0037). */
  serviceId?: string;
  /** Moving an existing visit: its appointment id, or the id of the booking
   *  request behind it. The server then lists the open times for that visit's
   *  own provider and length and leaves the visit itself out of the busy check
   *  (reschedule_slots, 0304). employeeId, anyProvider and durationMinutes are
   *  not used while this is set. */
  rescheduleId?: string | null;
  value: Date | null;
  onChange: (d: Date | null) => void;
  minDate?: Date;
}) {
  const theme = useTheme();
  const { t } = useTranslation(['booking', 'common']);
  const f = useFormat();
  const moving = !!rescheduleId;
  const ready = moving || ((anyProvider || !!employeeId) && !!durationMinutes);
  const provider = !moving && !anyProvider && ready ? employeeId ?? undefined : undefined;

  const fromKey = format(minDate ?? new Date(), 'yyyy-MM-dd');

  // One mode is active at a time; the inactive hook is disabled via its enabled
  // guard (undefined args), so only one RPC fires.
  const specificDays = useAvailableDays(
    businessId,
    provider,
    durationMinutes,
    !moving && !anyProvider && ready ? fromKey : undefined,
    LOOKAHEAD_DAYS,
  );
  const anyDays = useAvailableDaysAny(
    businessId,
    durationMinutes,
    !moving && anyProvider && ready ? fromKey : undefined,
    LOOKAHEAD_DAYS,
    serviceId,
  );
  const moveDays = useRescheduleDays(rescheduleId ?? undefined, fromKey, LOOKAHEAD_DAYS);
  const days = moving ? moveDays.data : anyProvider ? anyDays.data : specificDays.data;
  const daysLoading = moving
    ? moveDays.isLoading
    : anyProvider
      ? anyDays.isLoading
      : specificDays.isLoading;

  const [selectedDay, setSelectedDay] = useState<string | null>(
    value ? format(value, 'yyyy-MM-dd') : null,
  );

  // Default to the first available day once availability loads, and recover if
  // the current pick is no longer offered (e.g. the provider changed).
  useEffect(() => {
    if (!days || days.length === 0) return;
    setSelectedDay((cur) => (cur && days.includes(cur) ? cur : days[0]));
  }, [days]);

  // Only query slots for a day we know is in the current availability set —
  // avoids a flash of "no open times" while a stale day settles.
  const effectiveDay = selectedDay && days?.includes(selectedDay) ? selectedDay : undefined;
  const specificSlots = useAvailableSlots(
    businessId,
    provider,
    !moving && !anyProvider ? effectiveDay : undefined,
    durationMinutes,
  );
  const anySlots = useAvailableSlotsAny(
    businessId,
    !moving && anyProvider ? effectiveDay : undefined,
    durationMinutes,
    serviceId,
  );
  const moveSlots = useRescheduleSlots(rescheduleId ?? undefined, moving ? effectiveDay : undefined);
  const slots = moving ? moveSlots.data : anyProvider ? anySlots.data : specificSlots.data;
  const slotsLoading = moving
    ? moveSlots.isLoading
    : anyProvider
      ? anySlots.isLoading
      : specificSlots.isLoading;

  // Split the day's open times into morning / afternoon so the list reads
  // clearly. A segmented toggle slides between them; default to the half holding
  // the current (else earliest) slot.
  const amSlots = useMemo(() => (slots ?? []).filter((s) => s.getHours() < 12), [slots]);
  const pmSlots = useMemo(() => (slots ?? []).filter((s) => s.getHours() >= 12), [slots]);
  const [period, setPeriod] = useState<'AM' | 'PM'>('AM');
  useEffect(() => {
    if (!slots || slots.length === 0) return;
    if (value && slots.some((s) => s.getTime() === value.getTime())) {
      setPeriod(value.getHours() < 12 ? 'AM' : 'PM');
    } else {
      setPeriod(amSlots.length > 0 ? 'AM' : 'PM');
    }
    // Re-evaluate only when the slot set changes, not on every value tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots]);
  const visibleSlots = period === 'AM' ? amSlots : pmSlots;

  if (!ready) {
    return (
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('slots.pickFirst')}
      </Text>
    );
  }

  if (daysLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!days || days.length === 0) {
    return (
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}>
        {anyProvider && !moving
          ? t('slots.noAvailability', { count: LOOKAHEAD_DAYS })
          : t('slots.noAvailabilityProvider', { count: LOOKAHEAD_DAYS })}
      </Text>
    );
  }

  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dayStrip}
      >
        {days.map((key) => {
          const d = parseISO(key);
          const selected = key === selectedDay;
          const fg = selected ? theme.colors.onPrimary : theme.colors.onSurfaceVariant;
          return (
            <Pressable
              key={key}
              onPress={() => {
                setSelectedDay(key);
                onChange(null); // selection no longer valid for the new day
              }}
            >
              <Surface
                style={[
                  styles.dayChip,
                  {
                    backgroundColor: selected
                      ? theme.colors.primary
                      : theme.colors.surfaceVariant,
                  },
                ]}
                elevation={0}
              >
                <Text variant="labelSmall" style={{ color: fg }}>
                  {f.date(d, 'weekday')}
                </Text>
                <Text
                  variant="titleMedium"
                  style={{
                    color: selected ? theme.colors.onPrimary : theme.colors.onSurface,
                    fontWeight: '700',
                  }}
                >
                  {f.date(d, 'dayOfMonth')}
                </Text>
                <Text variant="labelSmall" style={{ color: fg }}>
                  {f.date(d, 'monthShort')}
                </Text>
              </Surface>
            </Pressable>
          );
        })}
      </ScrollView>

      {slotsLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : slots && slots.length > 0 ? (
        <View>
          <SegmentedButtons
            value={period}
            onValueChange={(v) => setPeriod(v as 'AM' | 'PM')}
            density="small"
            style={styles.period}
            buttons={[
              {
                value: 'AM',
                label: amSlots.length > 0 ? t('slots.amCount', { n: amSlots.length }) : t('slots.am'),
                icon: 'weather-sunny',
                disabled: amSlots.length === 0,
              },
              {
                value: 'PM',
                label: pmSlots.length > 0 ? t('slots.pmCount', { n: pmSlots.length }) : t('slots.pm'),
                icon: 'weather-sunset',
                disabled: pmSlots.length === 0,
              },
            ]}
          />
          <View style={styles.grid}>
            {visibleSlots.map((s) => {
              const selected = value?.getTime() === s.getTime();
              return (
                <Button
                  key={s.toISOString()}
                  compact
                  mode={selected ? 'contained' : 'outlined'}
                  onPress={() => onChange(s)}
                  style={styles.slot}
                  labelStyle={styles.slotLabel}
                >
                  {f.date(s, 'time')}
                </Button>
              );
            })}
          </View>
        </View>
      ) : (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 12 }}>
          {t('slots.noTimesLeft')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: 24, alignItems: 'center' },
  dayStrip: { gap: 8, paddingVertical: 12, paddingRight: 4 },
  dayChip: {
    width: 56,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: 'center',
    gap: 2,
  },
  period: { marginTop: 8, marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  slot: { marginBottom: 0, minWidth: 84 },
  slotLabel: { marginHorizontal: 8 },
});
