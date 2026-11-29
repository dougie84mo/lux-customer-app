// Drop-in for Paper's <Modal> when a sheet holds inputs but keeps its own
// layout. On iOS it is exactly Paper's Modal. On ANDROID, while the keyboard is
// up, the sheet is lifted above it and its height is capped to the room left.
//
// Paper centres a Modal in a full-screen layer the keyboard does not resize,
// and Android here is edge-to-edge, where adjustResize does nothing (Galaxy
// S23+, 2026-11-28). `scroll` (Android only) wraps the content in a
// ScrollView for sheets that have none of their own.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ComponentProps } from 'react';
import { Platform, ScrollView, StyleSheet, ViewStyle, useWindowDimensions } from 'react-native';
import { Modal } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardLift } from './useKeyboardHeight';

export function FormSheet({
  contentContainerStyle,
  scroll,
  children,
  ...rest
}: ComponentProps<typeof Modal> & { scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const lift = useKeyboardLift();
  if (Platform.OS !== 'android') {
    return (
      <Modal {...rest} contentContainerStyle={contentContainerStyle}>
        {children}
      </Modal>
    );
  }
  const flat = (StyleSheet.flatten(contentContainerStyle) ?? {}) as ViewStyle;
  const margin = typeof flat.margin === 'number' ? flat.margin : 16;
  const own = typeof flat.marginBottom === 'number' ? flat.marginBottom : margin;
  const ownMax = typeof flat.maxHeight === 'number' ? flat.maxHeight : Infinity;
  const room = windowHeight - insets.top - insets.bottom - lift - margin * 2;
  const maxHeight = lift > 0 ? Math.max(240, Math.min(ownMax, room)) : flat.maxHeight;
  return (
    <Modal
      {...rest}
      contentContainerStyle={[
        contentContainerStyle,
        lift > 0 && { marginBottom: own + lift },
        maxHeight !== undefined && { maxHeight },
      ]}
    >
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.body}>
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: { flexShrink: 1 },
});
