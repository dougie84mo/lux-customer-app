// A Paper Dialog that stays above the keyboard on ANDROID. On iOS it is
// exactly Paper's Dialog (each dialog keeps whatever it did before).
//
// Paper centres a Dialog in a full-screen layer the keyboard does not resize,
// and Android here is edge-to-edge, where adjustResize does nothing (seen on a
// Galaxy S23+, 2026-11-28). So on Android the dialog is lifted by the keyboard
// height and its height is capped to the room that is left.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ComponentProps } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { Dialog } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardLift } from './useKeyboardHeight';

type Props = Omit<ComponentProps<typeof Dialog>, 'children'> & {
  children: React.ReactNode;
};

export function FormDialog({ children, style, ...rest }: Props) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const lift = useKeyboardLift();
  if (Platform.OS !== 'android' || lift === 0) {
    return (
      <Dialog {...rest} style={style}>
        {children}
      </Dialog>
    );
  }
  const room = windowHeight - insets.top - insets.bottom - lift - 32;
  return (
    <Dialog {...rest} style={[style, { marginBottom: lift, maxHeight: Math.max(240, room) }]}>
      {children}
    </Dialog>
  );
}
