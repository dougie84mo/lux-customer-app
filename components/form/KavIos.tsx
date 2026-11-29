// Keeps a form's existing iOS KeyboardAvoidingView exactly as it was, and makes
// the same spot usable on ANDROID.
//
// iOS: renders React Native's KeyboardAvoidingView with the props it was given.
// Android: that component does nothing here (edge-to-edge, no window resize),
// so it is a plain View that lets an inner ScrollView shrink to the sheet it
// sits in; `scroll` adds a ScrollView for content that has none.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  KeyboardAvoidingViewProps,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

export function KavIos({
  children,
  scroll,
  ...props
}: KeyboardAvoidingViewProps & { children?: ReactNode; scroll?: boolean }) {
  if (Platform.OS === 'ios') return <KeyboardAvoidingView {...props}>{children}</KeyboardAvoidingView>;
  return (
    <View style={[styles.body, props.style]}>
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.body}>
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flexShrink: 1 },
});
