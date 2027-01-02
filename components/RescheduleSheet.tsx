import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Modal, Portal, Text, useTheme } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useFormat } from '@/lib/format';
import { SlotPicker } from './SlotPicker';
import { sheetMaxHeight } from '@/lib/sheet';

// Reusable "pick a new time" sheet. Drives the existing SlotPicker against a
// provider (or any provider) for a given service duration, then hands the chosen
// Date back to the caller, which owns the actual reschedule mutation (client vs
// staff). Selection resets every time the sheet opens.
export function RescheduleSheet({
  visible,
  businessId,
  employeeId,
  anyProvider = false,
  durationMinutes,
  rescheduleId,
  currentStart,
  submitting = false,
  error,
  onPick,
  onDismiss,
  onConfirm,
}: {
  visible: boolean;
  businessId?: string;
  employeeId?: string | null;
  anyProvider?: boolean;
  durationMinutes?: number;
  /** The visit being moved (appointment id, or its booking request's id), so
   *  its own current slot does not count as busy. Leave out for a request that
   *  has no appointment yet. */
  rescheduleId?: string | null;
  currentStart?: string | null;
  submitting?: boolean;
  /** Why the last "Confirm new time" was refused. Shown inside the box, above
   *  the buttons: a message bar on the page behind is covered by this box
   *  (hand test V2.38, 1/1/27). The caller clears it in `onPick`. */
  error?: string | null;
  /** A time was picked (or the box opened with none). */
  onPick?: (start: Date | null) => void;
  onDismiss: () => void;
  onConfirm: (start: Date) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation(['booking', 'common']);
  const f = useFormat();
  const [picked, setPicked] = useState<Date | null>(null);

  useEffect(() => {
    if (visible) setPicked(null);
  }, [visible]);

  const pick = (start: Date | null) => {
    setPicked(start);
    onPick?.(start);
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}
      >
        <Text variant="titleLarge" style={{ marginBottom: 2 }}>
          {t('reschedule.title')}
        </Text>
        {currentStart ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}>
            {t('reschedule.currently', { when: f.date(currentStart, 'weekdayDateTime') })}
          </Text>
        ) : null}

        <ScrollView keyboardShouldPersistTaps="handled" style={styles.picker}>
          <SlotPicker
            businessId={businessId}
            employeeId={employeeId}
            anyProvider={anyProvider}
            durationMinutes={durationMinutes}
            rescheduleId={rescheduleId}
            value={picked}
            onChange={pick}
          />
        </ScrollView>

        {error ? (
          <Text
            variant="bodyMedium"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[styles.error, { color: theme.colors.error }]}
          >
            {error}
          </Text>
        ) : null}

        <View style={styles.actions}>
          <Button onPress={onDismiss} disabled={submitting}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            mode="contained"
            disabled={!picked || submitting}
            loading={submitting}
            onPress={() => picked && onConfirm(picked)}
          >
            {t('reschedule.confirm')}
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  // A tall sheet of one fixed height: the days and times get most of the
  // screen, and the sheet does not change size from one day to the next. In
  // points, never a percentage (see lib/sheet.ts).
  sheet: { margin: 16, borderRadius: 20, padding: 20, height: sheetMaxHeight(0.85) },
  picker: { flex: 1 },
  error: { marginTop: 12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
});
