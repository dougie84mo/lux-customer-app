// Height of the on-screen keyboard while it is up (0 otherwise), on both
// platforms. Generalises useIosKeyboardHeight() from OrientationDialog.
//
// iOS reports the `Will` events (the height arrives before the animation, so a
// sheet can move with the keyboard); Android only has the `Did` events.
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/** ANDROID ONLY (0 on iOS, and no listeners there): how far a Paper Modal /
 *  Dialog must be lifted so the keyboard does not cover it. Android's
 *  `keyboardDidShow` height is measured from the top of the navigation bar,
 *  which is where Paper's Modal margin already ends (checked on a Galaxy S23+,
 *  2026-11-28). iOS keeps whatever each form did before. */
export function useKeyboardLift(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return Platform.OS === 'android' ? height : 0;
}
