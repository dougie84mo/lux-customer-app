// The body of a form screen, under its Appbar.Header.
//
//  - iOS: renders EXACTLY what the screen had before the kit (`ios="kav"` = a
//    KeyboardAvoidingView with behavior "padding" around the ScrollView;
//    `ios="adjust"` = a ScrollView with automaticallyAdjustKeyboardInsets). No
//    keyboard listeners run on iOS. Doug, 2026-11-28: iPhone must not change.
//  - Android: the app is edge-to-edge (app.json) and adjustResize does nothing,
//    so the keyboard simply covers the window (seen on a Galaxy S23+,
//    2026-11-28). iOS never resizes a React Native view either. So the screen
//    makes the room itself: it measures where its own bottom edge is on the
//    window and pads by whatever part of the keyboard overlaps it (a tab bar
//    under the screen counts as room the keyboard already covers).
//  - The focused field is scrolled into view when it gets focus and again on
//    `keyboardDidShow`: Android only fires the Did events, so the viewport has
//    not shrunk yet when a focus handler runs.
//  - `footer` (the submit bar) is pinned below the scroll area, above the
//    keyboard.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  TextInput,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardHeight } from './useKeyboardHeight';

const FIELD_MARGIN = 24;

type FormScreenProps = {
  children: ReactNode;
  /** What iOS rendered before the kit: 'kav' or 'adjust' (see top). Required so no screen changes on iPhone. */
  ios: 'kav' | 'adjust';
  /** Pinned above the scroll area (step tabs). */
  header?: ReactNode;
  /** Pinned under the scroll area (a submit bar). */
  footer?: ReactNode;
  /** Snackbars and the like: laid over the visible area, above the keyboard. */
  overlay?: ReactNode;
  /** The children are their own layout (own ScrollView + a pinned composer): no scroll wrapper. */
  plain?: boolean;
  refreshControl?: ScrollViewProps['refreshControl'];
  stickyHeaderIndices?: number[];
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollRef?: React.RefObject<ScrollView | null>;
};

function AndroidForm({
  children,
  header,
  footer,
  overlay,
  plain,
  refreshControl,
  stickyHeaderIndices,
  style,
  contentContainerStyle,
  scrollRef,
}: FormScreenProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const rootRef = useRef<View>(null);
  const ownScrollRef = useRef<ScrollView>(null);
  const scroll = scrollRef ?? ownScrollRef;
  const scrollY = useRef(0);
  const [bottomGap, setBottomGap] = useState(0);

  // Keyboard top, measured up from the bottom of the window.
  const keyboardTop = keyboard === 0 ? 0 : Platform.OS === 'ios' ? keyboard : keyboard + insets.bottom;

  const measure = useCallback(() => {
    // measure(), not measureInWindow(): on Android measureInWindow leaves the
    // status bar out of y (seen on a Galaxy S23+ 2026-11-28: y 64 for a view
    // that starts 97 points down), which made the pad one status bar short.
    // pageY is from the top of the app's root view, the whole window here.
    rootRef.current?.measure((_x, _y, _w, h, _pageX, pageY) => {
      if (h > 0) setBottomGap(Math.max(0, windowHeight - (pageY + h)));
    });
  }, [windowHeight]);

  useEffect(() => {
    // The screen's own position can change (tab bar, header): re-measure when
    // the keyboard moves, with no keyboard the pad is 0 anyway.
    if (keyboard > 0) measure();
  }, [keyboard, measure]);

  const pad = keyboard === 0 ? 0 : Math.max(0, keyboardTop - bottomGap);

  const revealFocused = useCallback(() => {
    const input = TextInput.State.currentlyFocusedInput?.();
    const root = rootRef.current;
    if (!input || !root) return;
    root.measureInWindow((_x, rootY, _w, rootH) => {
      input.measureInWindow((_ix, inputY, _iw, inputH) => {
        const visibleBottom = rootY + rootH - pad;
        const overBottom = inputY + inputH + FIELD_MARGIN - visibleBottom;
        const overTop = rootY + FIELD_MARGIN - inputY;
        if (overBottom > 0) scroll.current?.scrollTo({ y: scrollY.current + overBottom, animated: true });
        else if (overTop > 0) scroll.current?.scrollTo({ y: Math.max(0, scrollY.current - overTop), animated: true });
      });
    });
  }, [pad, scroll]);

  // Re-run once the padding has been applied and the viewport has shrunk.
  const lastFocused = useRef<unknown>(null);
  useEffect(() => {
    if (keyboard === 0) {
      lastFocused.current = null;
      return;
    }
    const id = setTimeout(revealFocused, 80);
    return () => clearTimeout(id);
  }, [keyboard, pad, revealFocused]);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => setTimeout(revealFocused, 80));
    return () => sub.remove();
  }, [revealFocused]);

  // Moving from field to field ("next") fires no keyboard event, so while the
  // keyboard is up a light poll brings a newly focused field into view. It acts
  // only when the focused field changed, so it never fights the user's scroll.
  useEffect(() => {
    if (keyboard === 0) return;
    const id = setInterval(() => {
      const now = TextInput.State.currentlyFocusedInput?.() ?? null;
      if (now && now !== lastFocused.current) {
        lastFocused.current = now;
        revealFocused();
      }
    }, 250);
    return () => clearInterval(id);
  }, [keyboard, revealFocused]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  };

  return (
    <View ref={rootRef} style={[styles.root, style, { paddingBottom: pad }]} onLayout={measure}>
      {header}
      {plain ? (
        children
      ) : (
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={contentContainerStyle}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          refreshControl={refreshControl}
          stickyHeaderIndices={stickyHeaderIndices}
          onScroll={onScroll}
          scrollEventThrottle={32}
        >
          {children}
        </ScrollView>
      )}
      {footer}
      {overlay ? (
        <View pointerEvents="box-none" style={[styles.overlay, { bottom: pad }]}>
          {overlay}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0 },
});

function IosForm({
  children,
  ios,
  header,
  footer,
  overlay,
  plain,
  refreshControl,
  stickyHeaderIndices,
  style,
  contentContainerStyle,
  scrollRef,
}: FormScreenProps) {
  if (ios === 'adjust') {
    return (
      <ScrollView
        ref={scrollRef}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={contentContainerStyle}
        refreshControl={refreshControl}
        stickyHeaderIndices={stickyHeaderIndices}
      >
        {children}
      </ScrollView>
    );
  }
  return (
    <KeyboardAvoidingView style={style ?? styles.root} behavior="padding">
      {header}
      {plain ? (
        children
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={contentContainerStyle}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          stickyHeaderIndices={stickyHeaderIndices}
        >
          {children}
        </ScrollView>
      )}
      {footer}
      {overlay}
    </KeyboardAvoidingView>
  );
}

export function FormScreen(props: FormScreenProps) {
  return Platform.OS === 'ios' ? <IosForm {...props} /> : <AndroidForm {...props} />;
}
