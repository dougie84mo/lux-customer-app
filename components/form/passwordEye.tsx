// The show / hide eye on a password field.
//
//   const [showPw, setShowPw] = useState(false);
//   <TextInput secureTextEntry={!showPw} right={passwordEye(showPw, () => setShowPw((v) => !v))} />
//
// Every password field gets one: a person who cannot see what they typed
// saves a password they do not know (hand test R4, 2026-12-20: a password was
// saved one character short and the sign-in screen had no eye to find out).
//
// A function, not a component: Paper only accepts a TextInput.Icon element
// itself as `right`, so a wrapper component would not be drawn.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ReactElement } from 'react';
import { TextInput } from 'react-native-paper';
import i18n from '@/lib/i18n';

export function passwordEye(shown: boolean, onToggle: () => void): ReactElement {
  return (
    <TextInput.Icon
      icon={shown ? 'eye-off' : 'eye'}
      accessibilityLabel={i18n.t(shown ? 'common:actions.hidePassword' : 'common:actions.showPassword')}
      onPress={onToggle}
    />
  );
}
