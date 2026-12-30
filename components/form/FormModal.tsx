// A form in a Paper Modal sheet that stays usable with the keyboard open.
//
//  - `header` is pinned ABOVE the scrolling body, so Cancel / Save never scroll
//    away when a field is brought into view.
//  - The sheet's height is capped in points (never a percentage: see
//    lib/sheet.ts) and is also capped to the space the keyboard leaves.
//  - Paper's Modal sits in a full-screen layer the keyboard does not resize,
//    so the sheet is lifted by the keyboard height (as OrientationDialog does).
//    That is true on Android too: the app is edge-to-edge (app.json), where
//    adjustResize does nothing and the keyboard simply covers the window.
//    Seen on a Galaxy S23+ 2026-11-28: without the lift the sheet shrank but
//    stayed centred on the whole screen, with its lower half under the keys.
//
// A sheet whose body is a LIST searched by typing (not a form to fill in and
// save) passes `keepKeyboard`: a drag or a tap on the body then leaves the
// keyboard up, because the list is scrolled and tapped while typing. It
// closes the keyboard itself (the keyboard's Done key, or its own button).
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ReactNode, RefObject } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { Modal, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardHeight } from './useKeyboardHeight';

const SHEET_MARGIN = 16;

export function FormModal({
  header,
  children,
  onDismiss,
  dismissable = true,
  maxHeightFraction = 0.88,
  scrollRef,
  keepKeyboard = false,
  dismissableBackButton,
}: {
  /** Pinned above the scrolling body (Cancel / title / Save). */
  header: ReactNode;
  children: ReactNode;
  onDismiss?: () => void;
  dismissable?: boolean;
  maxHeightFraction?: number;
  scrollRef?: RefObject<ScrollView | null>;
  /** Scrolling or tapping the body does not put the keyboard away. */
  keepKeyboard?: boolean;
  /** Android back closes the sheet even when `dismissable` is false. */
  dismissableBackButton?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardHeight();

  // iOS reports the keyboard height from the bottom of the screen, home
  // indicator included; Android reports it from the top of the navigation bar.
  const lift = Platform.OS === 'ios' ? Math.max(0, keyboard - insets.bottom) : keyboard;
  const room = windowHeight - insets.top - insets.bottom - lift - SHEET_MARGIN * 2;
  const maxHeight = Math.max(240, Math.min(Math.round(windowHeight * maxHeightFraction), room));

  return (
    <Modal
      visible
      onDismiss={onDismiss}
      dismissable={dismissable}
      dismissableBackButton={dismissableBackButton ?? dismissable}
      contentContainerStyle={[
        styles.sheet,
        { backgroundColor: theme.colors.surface, marginBottom: SHEET_MARGIN + lift, maxHeight },
      ]}
    >
      {header}
      <ScrollView
        ref={scrollRef}
        style={styles.body}
        keyboardShouldPersistTaps={keepKeyboard ? 'always' : 'handled'}
        keyboardDismissMode={keepKeyboard ? 'none' : Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        {children}
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { margin: SHEET_MARGIN, borderRadius: 20, padding: 16 },
  // flexShrink lets the body give up height to the pinned header's siblings.
  body: { flexShrink: 1 },
});
