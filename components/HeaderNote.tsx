import { Pressable, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

type HeaderNoteAction = { label: string; onPress: () => void };

/**
 * One line of context directly under a page's header: which mirror, which
 * dates, how many seats, what state.
 *
 * Paper's `Appbar.Content` draws its `subtitle` only on the old (MD2) theme.
 * This app is MD3, so a `subtitle` there is dropped without a warning: never
 * pass one. Put the line here instead, as the first thing after the header.
 *
 * `action` adds a quiet text link at the end of the same row, for the one
 * place the line's figure is changed (Team: seats, to Subscription). Leave it
 * out for anyone who may not make that change.
 *
 * Copied, not packaged: keep identical in app/ and customer-app/.
 */
export function HeaderNote({ children, action }: { children: string; action?: HeaderNoteAction }) {
  const theme = useTheme();
  if (!action) {
    return (
      <Text
        variant="labelLarge"
        numberOfLines={2}
        style={[styles.note, { color: theme.colors.onSurfaceVariant }]}
      >
        {children}
      </Text>
    );
  }
  return (
    <View style={[styles.note, styles.row]}>
      <Text
        variant="labelLarge"
        numberOfLines={2}
        style={[styles.text, { color: theme.colors.onSurfaceVariant }]}
      >
        {children}
      </Text>
      <Pressable onPress={action.onPress} accessibilityRole="link" hitSlop={12}>
        <Text variant="labelLarge" style={{ color: theme.colors.primary }}>
          {action.label}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1 },
});
