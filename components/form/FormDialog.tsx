// A Paper Dialog that stays above the keyboard on iOS and Android.
//
// Paper centres a Dialog in a full-screen layer the keyboard does not resize
// (iOS), and Android here is edge-to-edge, where adjustResize does nothing
// (seen on a Galaxy S23+, 2026-11-28). So while the keyboard is up the dialog
// is lifted by the keyboard height and its height is capped, in points, to the
// room that is left (never a percentage: see lib/sheet.ts). This is the same
// approach FormModal uses for sheets. iOS reports the height from the bottom of
// the screen, home indicator included, and Paper's Modal wrapper already keeps
// clear of that inset, so it is subtracted there (hand test R2.42, 2026-12-16:
// on iOS the keyboard covered Cancel / Send of the review dialog).
//
// Tapping anywhere in the dialog that is not a control puts the keyboard away,
// which is the way out of a multiline field (Return only adds a line).
//
// A LONG form (more than fits with the keyboard up) is written as
//
//   <FormDialog tall …>
//     <FormDialogScroll title="…"> fields </FormDialogScroll>
//     <FormDialogActions> buttons </FormDialogActions>
//   </FormDialog>
//
// The title then scrolls with the fields and the button row is a narrow strip,
// so nearly the whole dialog is the form (hand test R2.42, 2026-12-17: with a
// pinned two-line title and Paper's 88pt button band, "Adjust pay" showed two
// fields above the keyboard and cut the Note field). The field being typed in
// is scrolled back into view when the keyboard shrinks the dialog. Paper's own
// Dialog.Title / Dialog.ScrollArea / Dialog.Actions stay right for short dialogs.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ComponentProps, ReactNode, useCallback, useEffect, useRef } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  TextInput,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { Dialog, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardHeight } from './useKeyboardHeight';

type Props = Omit<ComponentProps<typeof Dialog>, 'children'> & {
  children: React.ReactNode;
  /** A long form built from FormDialogScroll + FormDialogActions: the dialog
   *  may use most of the screen and its top band is tightened. */
  tall?: boolean;
};

const DIALOG_MARGIN = 16;
// Paper gives a Dialog a 44pt margin above and below on Android (its shadow).
const DIALOG_CHROME = Platform.OS === 'android' ? 88 : DIALOG_MARGIN * 2;
const TALL_FRACTION = 0.88;
const REVEAL_PAD = 24;

export function FormDialog({ children, style, tall = false, ...rest }: Props) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const lift = Platform.OS === 'ios' ? Math.max(0, keyboard - insets.bottom) : keyboard;
  // Paper clones the first child to add the title's top margin; the Pressable
  // is that first child, so it carries the margin and the layout is unchanged.
  const body = (
    <Pressable accessible={false} onPress={Keyboard.dismiss} style={tall ? styles.tallBody : styles.body}>
      {children}
    </Pressable>
  );
  if (lift === 0) {
    // In points, never a percentage (lib/sheet.ts).
    const idleCap = tall
      ? {
          maxHeight: Math.max(
            240,
            Math.min(
              Math.round(windowHeight * TALL_FRACTION),
              windowHeight - insets.top - insets.bottom - DIALOG_CHROME,
            ),
          ),
        }
      : null;
    return (
      <Dialog {...rest} style={[idleCap, style]}>
        {body}
      </Dialog>
    );
  }
  const room = windowHeight - insets.top - insets.bottom - lift - DIALOG_MARGIN * 2;
  return (
    <Dialog {...rest} style={[style, { marginBottom: lift, maxHeight: Math.max(240, room) }]}>
      {body}
    </Dialog>
  );
}

/** The scrolling body of a `tall` FormDialog. The title is the first thing in
 *  the scroll, so it leaves the screen as the form is scrolled. */
export function FormDialogScroll({
  title,
  children,
  contentStyle,
}: {
  title?: string;
  children: ReactNode;
  /** Layout of the fields, for example a gap between them. */
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const offset = useRef(0);
  const viewport = useRef(0);
  const keyboard = useKeyboardHeight();

  const reveal = useCallback(() => {
    const input = TextInput.State.currentlyFocusedInput();
    if (!input || !content.current || viewport.current === 0) return;
    input.measureLayout(
      content.current,
      (_x, y, _w, h) => {
        const top = Math.max(0, y - REVEAL_PAD);
        const bottom = y + h + REVEAL_PAD;
        if (bottom > offset.current + viewport.current) {
          scroll.current?.scrollTo({ y: bottom - viewport.current, animated: true });
        } else if (top < offset.current) {
          scroll.current?.scrollTo({ y: top, animated: true });
        }
      },
      // The focused field is not in this dialog: nothing to do.
      () => {},
    );
  }, []);

  // The keyboard has just shrunk the dialog (or moved to another field): wait
  // for that layout, then bring the field being typed in back into view.
  useEffect(() => {
    if (keyboard === 0) return;
    const timer = setTimeout(reveal, 250);
    return () => clearTimeout(timer);
  }, [keyboard, reveal]);

  return (
    <Dialog.ScrollArea style={styles.scrollArea}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
        onLayout={(e) => {
          viewport.current = e.nativeEvent.layout.height;
        }}
      >
        <View ref={content} collapsable={false} style={[styles.scrollContent, contentStyle]}>
          {title ? (
            <Text variant="headlineSmall" accessibilityRole="header" style={styles.scrollTitle}>
              {title}
            </Text>
          ) : null}
          {children}
        </View>
      </ScrollView>
    </Dialog.ScrollArea>
  );
}

/** The button row of a `tall` FormDialog: a narrow strip under the scroll. */
export function FormDialogActions({ style, ...rest }: ComponentProps<typeof Dialog.Actions>) {
  return <Dialog.Actions {...rest} style={[styles.actions, style]} />;
}

const styles = StyleSheet.create({
  body: { flexShrink: 1 },
  // Overrides the 24pt Paper adds above a dialog's first child: the scroll
  // starts just under the rounded top edge.
  tallBody: { flexShrink: 1, marginTop: 8 },
  // No line above (the title is inside the scroll), the line below stays; no
  // side padding, so the scroll bar sits at the dialog's edge.
  scrollArea: { borderTopWidth: 0, marginBottom: 0, paddingHorizontal: 0 },
  scrollContent: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 16 },
  scrollTitle: { marginBottom: 12 },
  // Paper: 24pt above the buttons (the scroll area's margin) and 24pt below.
  actions: { flexGrow: 0, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
});
