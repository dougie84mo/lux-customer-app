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
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ComponentProps } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { Dialog } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardHeight } from './useKeyboardHeight';

type Props = Omit<ComponentProps<typeof Dialog>, 'children'> & {
  children: React.ReactNode;
};

const DIALOG_MARGIN = 16;

export function FormDialog({ children, style, ...rest }: Props) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const lift = Platform.OS === 'ios' ? Math.max(0, keyboard - insets.bottom) : keyboard;
  // Paper clones the first child to add the title's top margin; the Pressable
  // is that first child, so it carries the margin and the layout is unchanged.
  const body = (
    <Pressable accessible={false} onPress={Keyboard.dismiss} style={styles.body}>
      {children}
    </Pressable>
  );
  if (lift === 0) {
    return (
      <Dialog {...rest} style={style}>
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

const styles = StyleSheet.create({
  body: { flexShrink: 1 },
});
