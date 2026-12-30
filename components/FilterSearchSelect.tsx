// One filter section whose choices are found by typing: a list that grows
// with the client's history (the shops and services in My bookings), where a
// checklist of every entry gets long.
//
// The rule is Doug's (12/29): nothing picked = everything is shown; one or
// more picked = only those; removing the last pick shows everything again.
// The choices are only the ones handed in (the client's own bookings): text
// that matches none of them cannot become a pick. Tapping the box lists them
// all; typing narrows the list.
//
// It behaves as a search field does (Doug, 12/29): scrolling the list or
// tapping elsewhere in the pop-up closes neither the list nor the keyboard
// (the pop-up passes `keepKeyboard` to FormModal). The list is open or closed
// by `open`, not by whether the box has the cursor. The keyboard goes away by
// its own Done key or by "Hide keyboard" under the box; the arrow in the box
// closes the list and the keyboard together.
import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Button, Chip, List, Text, TextInput, useTheme } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useKeyboardHeight } from '@/components/form/useKeyboardHeight';
import { searchFilterOptions, type FilterOption } from '@/lib/bookingLogic';

export function FilterSearchSelect({
  title,
  placeholder,
  allLabel,
  options,
  picked,
  onChange,
  open,
  onOpenChange,
}: {
  title: string;
  placeholder: string;
  /** Shown under the box while nothing is picked, e.g. "Showing all 4 businesses". */
  allLabel: string;
  options: FilterOption[];
  /** The ids picked; empty = everything is shown. */
  picked: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** The list of choices is showing. */
  open: boolean;
  /** The box was tapped (true) or its list was closed (false). */
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('booking');
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const keyboardUp = useKeyboardHeight() > 0;

  const chosen = options.filter((o) => picked.has(o.id));
  const matches = open ? searchFilterOptions(options, query) : [];

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  // A pick made from the list empties the box, ready for the next one.
  const pick = (id: string) => {
    if (!picked.has(id)) setQuery('');
    toggle(id);
  };
  const close = () => {
    setQuery('');
    Keyboard.dismiss();
    onOpenChange(false);
  };

  return (
    <View>
      <Text variant="titleSmall" style={styles.head}>
        {title}
      </Text>

      {chosen.length > 0 ? (
        <View style={styles.chips}>
          {chosen.map((o) => (
            <Chip
              key={o.id || 'none'}
              compact
              onClose={() => toggle(o.id)}
              closeIconAccessibilityLabel={t('myBookings.filters.removeChoice', { name: o.label })}
              style={styles.chip}
            >
              {o.label}
            </Chip>
          ))}
        </View>
      ) : null}

      <TextInput
        mode="outlined"
        dense
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          if (!open) onOpenChange(true);
        }}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="done"
        onFocus={() => onOpenChange(true)}
        left={<TextInput.Icon icon="magnify" />}
        right={
          query.length > 0 ? (
            <TextInput.Icon
              icon="close"
              onPress={() => setQuery('')}
              accessibilityLabel={t('myBookings.filters.clearSearch')}
            />
          ) : open ? (
            <TextInput.Icon
              icon="chevron-up"
              // Paper puts the cursor back in the box when one of its icons
              // is pressed while the box has none, and the box opens its list
              // on getting the cursor: after the keyboard was hidden, this
              // arrow closed the list and it reopened at once.
              forceTextInputFocus={false}
              onPress={close}
              accessibilityLabel={t('myBookings.filters.closeList')}
            />
          ) : (
            <TextInput.Icon
              icon="chevron-down"
              onPress={() => onOpenChange(true)}
              accessibilityLabel={t('myBookings.filters.openList')}
            />
          )
        }
      />

      <View style={styles.summaryRow}>
        <Text variant="bodySmall" style={[styles.summary, { color: theme.colors.onSurfaceVariant }]}>
          {chosen.length === 0
            ? allLabel
            : t('myBookings.filters.someShown', { selected: chosen.length, total: options.length })}
        </Text>
        {open && keyboardUp ? (
          <Button compact mode="text" icon="keyboard-close" onPress={() => Keyboard.dismiss()}>
            {t('myBookings.filters.hideKeyboard')}
          </Button>
        ) : null}
      </View>

      {open ? (
        <View>
          {matches.map((o) => {
            const on = picked.has(o.id);
            return (
              <List.Item
                key={o.id || 'none'}
                title={o.label}
                onPress={() => pick(o.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                titleStyle={on ? { color: theme.colors.primary } : undefined}
                left={(p) => (
                  <List.Icon
                    {...p}
                    icon={on ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    color={on ? theme.colors.primary : theme.colors.onSurfaceVariant}
                  />
                )}
                style={styles.row}
              />
            );
          })}
          {matches.length === 0 ? (
            <Text variant="bodySmall" style={[styles.note, { color: theme.colors.onSurfaceVariant }]}>
              {t('myBookings.filters.noResults', { query: query.trim() })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: 4, marginBottom: 6, opacity: 0.7 },
  // The row keeps one height whether or not the button is showing.
  summaryRow: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  summary: { flex: 1 },
  row: { paddingVertical: 0 },
  note: { paddingVertical: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8 },
  chip: { marginBottom: 0 },
});
