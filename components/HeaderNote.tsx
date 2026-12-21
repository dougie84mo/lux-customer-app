import { StyleSheet } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

/**
 * One line of context directly under a page's header: which mirror, which
 * dates, how many seats, what state.
 *
 * Paper's `Appbar.Content` draws its `subtitle` only on the old (MD2) theme.
 * This app is MD3, so a `subtitle` there is dropped without a warning: never
 * pass one. Put the line here instead, as the first thing after the header.
 *
 * Copied, not packaged: keep identical in app/ and customer-app/.
 */
export function HeaderNote({ children }: { children: string }) {
  const theme = useTheme();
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

const styles = StyleSheet.create({
  note: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
});
