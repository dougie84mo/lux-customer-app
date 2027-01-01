// A text button whose label may run onto a second line.
//
// Paper's Button fixes its label to one line (numberOfLines={1}) and ends a
// longer one with "…". That cut off "Prepay the full price instead ($47.03
// with the Service fee)", and the part that went missing is the amount the
// client is about to pay. This looks like a Paper `mode="text"` button (same
// type, colours, shape and touch height) and lets the label wrap, centred.
// Use it only where the words cannot be made shorter.
import { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Text, TouchableRipple, useTheme } from 'react-native-paper';

type Props = {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function WrappingTextButton({ children, onPress, disabled, style, testID }: Props) {
  const theme = useTheme();
  const color = disabled ? theme.colors.onSurfaceDisabled : theme.colors.primary;
  return (
    <View style={[styles.shape, { borderRadius: 5 * theme.roundness }, style]}>
      <TouchableRipple
        borderless
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        testID={testID}
        style={[styles.touch, { borderRadius: 5 * theme.roundness }]}
      >
        <Text variant="labelLarge" style={[styles.label, { color }]}>
          {children}
        </Text>
      </TouchableRipple>
    </View>
  );
}

const styles = StyleSheet.create({
  shape: { overflow: 'hidden' },
  // 40 high with one line of text, like a Paper button; taller when it wraps.
  touch: { minHeight: 40, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 12 },
  label: { textAlign: 'center' },
});
