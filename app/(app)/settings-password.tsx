import { useCallback, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Appbar, Button, HelperText, Icon, Text, TextInput, useTheme } from 'react-native-paper';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { tMessage } from '@/lib/i18n';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { supabase } from '@/lib/supabase';
import { changePasswordSchema } from '@/lib/schemas';
import { findTotpFactorId, isMfaRequiredError } from '@/lib/mfa';
import { passwordRefusalMessage } from '@/lib/passwordErrors';
import { MfaCodeDialog } from '@/components/MfaCodeDialog';
import { FormScreen } from '@/components/form/FormScreen';
import { passwordEye } from '@/components/form/passwordEye';

type PasswordField = 'newPassword' | 'confirmPassword';

// What the page says about the last attempt, in a line above the button. It
// used to be a snackbar at the bottom of the screen, which the keyboard
// covered: the password changed and nothing visible said so (R4.28).
type Outcome = { kind: 'done' | 'problem'; text: string };

// "It worked" green for a light and a dark screen (the business app's status
// palette, lib/theme.ts `positive`; written out so this page stays the same
// file in both apps).
const DONE_COLOR = { light: '#2f7a4a', dark: '#6ec38c' };

// Account & sign-in › Password — set a new password while signed in.
//
// Its own page since 2026-12-20 (Doug, hand test R4): the form used to sit in
// the middle of Account & sign-in in LUX Booking, and the business app had no
// way to change a password short of Forgot password on the sign-in screen.
//
// Auth signs the account's other devices out when the password changes; this
// device stays signed in. An account with two-step sign-in owes its
// authenticator code first (lib/mfa.ts).
//
// Copied, not packaged: keep identical in app/ and customer-app/.
function SettingsPasswordScreen() {
  const theme = useTheme();
  const doneColor = theme.dark ? DONE_COLOR.dark : DONE_COLOR.light;
  const { t } = useTranslation(['account', 'auth', 'common']);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // Plain state, validated with the shared Zod schema. Current-password
  // verification stays disabled (see changePasswordSchema).
  const [pw, setPw] = useState({ next: '', confirm: '' });
  const [pwErrors, setPwErrors] = useState<Partial<Record<PasswordField, string>>>({});
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [showPw, setShowPw] = useState(false);
  // Set = the authenticator code prompt is open.
  const [mfaFactor, setMfaFactor] = useState<string | null>(null);

  // The page stays mounted behind the tabs: a password typed and left here
  // must not be waiting, readable with the eye, the next time it opens.
  useFocusEffect(
    useCallback(
      () => () => {
        setPw({ next: '', confirm: '' });
        setPwErrors({});
        setShowPw(false);
        setMfaFactor(null);
        setOutcome(null);
      },
      [],
    ),
  );

  const savePassword = async () => {
    const { error } = await supabase.auth.updateUser({ password: pw.next });
    if (error) throw error;
    setPw({ next: '', confirm: '' });
    setShowPw(false);
    // Keyboard away first, so the line below is on screen when it appears.
    Keyboard.dismiss();
    setOutcome({ kind: 'done', text: t('signIn.passwordUpdatedOthersOut') });
  };

  const savePasswordAfterCode = async () => {
    try {
      await savePassword();
    } catch (err: any) {
      // A password Auth will not take is explained under the field
      // (lib/passwordErrors.ts), where it stays while the person fixes it.
      if (isMfaRequiredError(err)) setOutcome({ kind: 'problem', text: t('auth:mfa.required') });
      else setPwErrors({ newPassword: passwordRefusalMessage(err) });
    } finally {
      setMfaFactor(null);
    }
  };

  const onChangePassword = async () => {
    setPwErrors({});
    setOutcome(null);
    const parsed = changePasswordSchema.safeParse({
      newPassword: pw.next,
      confirmPassword: pw.confirm,
    });
    if (!parsed.success) {
      const next: Partial<Record<PasswordField, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as PasswordField;
        if (!next[key]) next[key] = issue.message;
      }
      setPwErrors(next);
      return;
    }
    setPwSubmitting(true);
    try {
      await savePassword();
    } catch (err: any) {
      if (isMfaRequiredError(err)) {
        const factorId = await findTotpFactorId().catch(() => null);
        if (factorId) setMfaFactor(factorId);
        else setOutcome({ kind: 'problem', text: t('auth:mfa.required') });
      } else {
        setPwErrors({ newPassword: passwordRefusalMessage(err) });
      }
    } finally {
      setPwSubmitting(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header mode="small" elevated>
        <Appbar.BackAction onPress={() => router.back()} />
        <Appbar.Content title={t('signIn.password')} />
      </Appbar.Header>

      <FormScreen ios="adjust" contentContainerStyle={styles.form}>
        <TextInput
          label={t('signIn.newPassword')}
          mode="outlined"
          autoCapitalize="none"
          autoComplete="password-new"
          textContentType="newPassword"
          secureTextEntry={!showPw}
          value={pw.next}
          onChangeText={(v) => setPw((s) => ({ ...s, next: v }))}
          error={!!pwErrors.newPassword}
          right={passwordEye(showPw, () => setShowPw((v) => !v))}
        />
        <HelperText type="error" visible={!!pwErrors.newPassword}>
          {tMessage(pwErrors.newPassword)}
        </HelperText>
        <TextInput
          label={t('signIn.confirmPassword')}
          mode="outlined"
          autoCapitalize="none"
          autoComplete="password-new"
          textContentType="newPassword"
          secureTextEntry={!showPw}
          value={pw.confirm}
          onChangeText={(v) => setPw((s) => ({ ...s, confirm: v }))}
          error={!!pwErrors.confirmPassword}
          right={passwordEye(showPw, () => setShowPw((v) => !v))}
        />
        <HelperText type="error" visible={!!pwErrors.confirmPassword}>
          {tMessage(pwErrors.confirmPassword)}
        </HelperText>
        {outcome && (
          <View style={styles.outcome} accessibilityLiveRegion="polite">
            <Icon
              source={outcome.kind === 'done' ? 'check-circle' : 'alert-circle'}
              size={20}
              color={outcome.kind === 'done' ? doneColor : theme.colors.error}
            />
            <Text
              variant="bodyMedium"
              style={[
                styles.outcomeText,
                { color: outcome.kind === 'done' ? doneColor : theme.colors.error },
              ]}
            >
              {outcome.text}
            </Text>
          </View>
        )}
        <Button
          mode="contained"
          style={styles.submit}
          disabled={pwSubmitting}
          loading={pwSubmitting}
          onPress={onChangePassword}
        >
          {t('signIn.updatePassword')}
        </Button>
      </FormScreen>

      <MfaCodeDialog
        factorId={mfaFactor}
        onVerified={savePasswordAfterCode}
        onCancel={() => {
          setMfaFactor(null);
          setOutcome({ kind: 'problem', text: t('auth:mfa.notChanged') });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { paddingHorizontal: 16, paddingVertical: 16 },
  outcome: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 12 },
  outcomeText: { flex: 1 },
  submit: { marginTop: 4, alignSelf: 'flex-start' },
});

export default withScreenErrorBoundary(SettingsPasswordScreen);
