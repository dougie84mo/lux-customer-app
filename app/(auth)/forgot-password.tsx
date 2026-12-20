import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  HelperText,
  Snackbar,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { holdAuthRedirect } from '@/lib/authRedirectHold';
import { findTotpFactorId, isMfaRequiredError } from '@/lib/mfa';
import { isSessionGoneError, passwordRefusalMessage } from '@/lib/passwordErrors';
import { expectedSignOut } from '@/lib/sessionEnded';
import { MfaCodeDialog } from '@/components/MfaCodeDialog';
import { resetConfirmSchema, resetRequestSchema } from '@/lib/schemas';
import { tMessage } from '@/lib/i18n';
import { useTranslation } from 'react-i18next';
import { FormScreen } from '@/components/form/FormScreen';
import { passwordEye } from '@/components/form/passwordEye';

type Step = 'request' | 'confirm';
type ConfirmField = 'token' | 'newPassword' | 'confirmPassword';

// OTP-based password reset. Step 1 emails a numeric recovery code (length is
// the Supabase "Email OTP length" setting, 6–10 digits); step 2
// verifies it (which establishes a recovery session) and sets the new password.
// A successful reset lands the user in /(app), signed in with the new password.
//
// The recovery session exists from the moment the code is accepted, before
// any password is saved. Until one is, it is only good on this screen: the
// (auth) layout is held from moving on (lib/authRedirectHold.ts), a password
// Auth will not take is explained under the field and can be tried again on
// the same session (the code is used up by then), and every way off the
// screen ends the session. No path leaves a person signed in on the old
// password.
export default function ForgotPassword() {
  const theme = useTheme();
  const { t } = useTranslation(['auth', 'common']);
  const [step, setStep] = useState<Step>('request');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);

  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);

  const [confirm, setConfirm] = useState({ token: '', next: '', confirmPw: '' });
  const [confirmErrors, setConfirmErrors] = useState<Partial<Record<ConfirmField, string>>>({});

  const sendCode = async () => {
    setEmailError(null);
    const parsed = resetRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? 'auth:validation.email');
      return;
    }
    setSubmitting(true);
    try {
      // Supabase doesn't reveal whether the address exists, so this resolves
      // without error for unknown emails — we move to the code step regardless.
      // Lowercase so the request and the later verify key off the same value
      // GoTrue stores (emails are normalized to lowercase server-side).
      const { error } = await supabase.auth.resetPasswordForEmail(
        parsed.data.email.toLowerCase(),
      );
      if (error) throw error;
      setStep('confirm');
      setFeedback(t('forgot.codeSent'));
    } catch (err: any) {
      setFeedback(err?.message ?? t('forgot.sendFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  // An account with two-step sign-in owes its authenticator code before Auth
  // will save the new password (lib/mfa.ts). The password waits here meanwhile.
  const [mfaFactor, setMfaFactor] = useState<string | null>(null);
  const pendingPassword = useRef('');

  // True from the code being accepted until the password is saved or the
  // recovery session is ended. The ref is for the steps below and the way
  // out; the state greys the code field, which has done its job.
  const [codeAccepted, setCodeAccepted] = useState(false);
  const recoveryOpen = useRef(false);
  const setRecovery = (open: boolean) => {
    recoveryOpen.current = open;
    setCodeAccepted(open);
  };

  const working = useRef(false); // a reset step is running
  const gone = useRef(false); // this screen was left

  // Ends the recovery session, then lets the (auth) layout move again. In that
  // order, or the layout would carry the person into the app first.
  const endRecoverySession = async () => {
    recoveryOpen.current = false;
    await expectedSignOut(() => supabase.auth.signOut({ scope: 'local' })).catch(() => {});
    holdAuthRedirect(false);
    setCodeAccepted(false);
  };

  // Any way off this screen: never leave the hold set, and never leave the
  // recovery session behind. A step still running does this itself when done.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (working.current) return;
      if (recoveryOpen.current) void endRecoverySession();
      else holdAuthRedirect(false);
    };
  }, []);

  const passwordSaved = () => {
    setRecovery(false);
    holdAuthRedirect(false);
    router.replace('/(app)');
  };

  // Auth would not save the new password, or could not be reached. The person
  // stays here with the reason under the field; the next try saves on the
  // same session.
  const passwordNotSaved = async (err: unknown) => {
    let lost = isSessionGoneError(err);
    if (!lost) {
      const { data } = await supabase.auth
        .getSession()
        .catch(() => ({ data: { session: null } }));
      lost = !data.session;
    }
    if (lost) {
      // The session the code opened is gone: only a new code can go on.
      await endRecoverySession();
      setConfirm((s) => ({ ...s, token: '' }));
      setConfirmErrors({ token: 'auth:forgot.codeInvalid' });
      return;
    }
    setConfirmErrors({ newPassword: passwordRefusalMessage(err) });
  };

  const finishResetAfterCode = async () => {
    const password = pendingPassword.current;
    pendingPassword.current = '';
    const { error } = await supabase.auth
      .updateUser({ password })
      .catch((err: unknown) => ({ error: err }));
    setMfaFactor(null);
    if (!error) {
      passwordSaved();
    } else if (isMfaRequiredError(error)) {
      await endRecoverySession();
      setFeedback(t('mfa.required'));
    } else {
      await passwordNotSaved(error);
    }
  };

  // Backing out of the code prompt must not leave the person signed in by the
  // reset code with the old password still in place.
  const cancelCode = async () => {
    pendingPassword.current = '';
    setMfaFactor(null);
    await endRecoverySession();
    setFeedback(t('mfa.notChanged'));
  };

  const resetPassword = async () => {
    setConfirmErrors({});
    const parsed = resetConfirmSchema.safeParse({
      token: confirm.token,
      newPassword: confirm.next,
      confirmPassword: confirm.confirmPw,
    });
    if (!parsed.success) {
      const next: Partial<Record<ConfirmField, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as ConfirmField;
        if (!next[key]) next[key] = issue.message;
      }
      setConfirmErrors(next);
      return;
    }
    setSubmitting(true);
    working.current = true;
    // Checking the code signs the person in, and the (auth) layout would move
    // on to the app before the new password is saved. Hold it until then.
    holdAuthRedirect(true);
    try {
      // A second try after a refused password: the code is already used and
      // its session is still open, so go straight to saving.
      if (!recoveryOpen.current) {
        const { error: verifyError } = await supabase.auth.verifyOtp({
          email: email.trim().toLowerCase(),
          token: parsed.data.token,
          type: 'recovery',
        });
        if (verifyError) {
          // Stored as a key like the Zod messages; rendered with tMessage.
          setConfirmErrors({ token: 'auth:forgot.codeInvalid' });
          return;
        }
        setRecovery(true);
      }
      const { error: updateError } = await supabase.auth.updateUser({
        password: parsed.data.newPassword,
      });
      if (!updateError) {
        passwordSaved();
        return;
      }
      if (isMfaRequiredError(updateError)) {
        const factorId = await findTotpFactorId().catch(() => null);
        if (factorId) {
          pendingPassword.current = parsed.data.newPassword;
          setMfaFactor(factorId);
          return;
        }
        // No authenticator to ask for: the password cannot be changed here.
        await endRecoverySession();
        setFeedback(t('mfa.required'));
        return;
      }
      await passwordNotSaved(updateError);
    } catch (err) {
      if (recoveryOpen.current) await passwordNotSaved(err);
      else setFeedback(t('forgot.resetFailed'));
    } finally {
      working.current = false;
      // Left while this ran: there is no screen to try again on.
      if (gone.current && recoveryOpen.current) await endRecoverySession();
      if (!recoveryOpen.current) holdAuthRedirect(false);
      setSubmitting(false);
    }
  };

  return (
    <FormScreen ios="kav" style={{ flex: 1, backgroundColor: theme.colors.background }} contentContainerStyle={styles.scroll} overlay={
<>
<Snackbar visible={!!feedback} onDismiss={() => setFeedback(null)} duration={5000}>
        {feedback ?? ''}
      </Snackbar>
<MfaCodeDialog factorId={mfaFactor} onVerified={finishResetAfterCode} onCancel={cancelCode} />
</>
}>
        <View style={styles.header}>
          <Text variant="headlineMedium" style={{ fontWeight: '700' }}>
            {t('forgot.title')}
          </Text>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
            {step === 'request'
              ? t('forgot.subtitleRequest')
              : t('forgot.subtitleConfirm', { email: email.trim() })}
          </Text>
        </View>

        {step === 'request' ? (
          <>
            <TextInput
              label={t('forgot.email')}
              mode="outlined"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
              error={!!emailError}
            />
            <HelperText type="error" visible={!!emailError}>
              {tMessage(emailError)}
            </HelperText>
            <Button
              mode="contained"
              onPress={sendCode}
              loading={submitting}
              disabled={submitting}
              style={styles.primary}
            >
              {t('forgot.sendCode')}
            </Button>
          </>
        ) : (
          <>
            <TextInput
              label={t('forgot.code')}
              mode="outlined"
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={10}
              value={confirm.token}
              onChangeText={(v) => setConfirm((s) => ({ ...s, token: v.replace(/\D/g, '') }))}
              error={!!confirmErrors.token}
              disabled={codeAccepted}
            />
            <HelperText type="error" visible={!!confirmErrors.token}>
              {tMessage(confirmErrors.token)}
            </HelperText>

            <TextInput
              label={t('forgot.newPassword')}
              mode="outlined"
              autoCapitalize="none"
              autoComplete="password-new"
              textContentType="newPassword"
              secureTextEntry={!showPw}
              value={confirm.next}
              onChangeText={(v) => setConfirm((s) => ({ ...s, next: v }))}
              error={!!confirmErrors.newPassword}
              right={passwordEye(showPw, () => setShowPw((v) => !v))}
            />
            <HelperText type="error" visible={!!confirmErrors.newPassword}>
              {tMessage(confirmErrors.newPassword)}
            </HelperText>

            <TextInput
              label={t('forgot.confirmPassword')}
              mode="outlined"
              autoCapitalize="none"
              autoComplete="password-new"
              textContentType="newPassword"
              secureTextEntry={!showPw}
              value={confirm.confirmPw}
              onChangeText={(v) => setConfirm((s) => ({ ...s, confirmPw: v }))}
              error={!!confirmErrors.confirmPassword}
              right={passwordEye(showPw, () => setShowPw((v) => !v))}
            />
            <HelperText type="error" visible={!!confirmErrors.confirmPassword}>
              {tMessage(confirmErrors.confirmPassword)}
            </HelperText>

            <Button
              mode="contained"
              onPress={resetPassword}
              loading={submitting}
              disabled={submitting}
              style={styles.primary}
            >
              {t('forgot.resetPassword')}
            </Button>
            {codeAccepted ? null : (
              <Button mode="text" onPress={sendCode} disabled={submitting} style={styles.secondary}>
                {t('forgot.resendCode')}
              </Button>
            )}
          </>
        )}

        <Button
          mode="text"
          onPress={() => router.replace('/(auth)/login')}
          style={styles.secondary}
        >
          {t('forgot.backToSignIn')}
        </Button>
      </FormScreen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 24,
    paddingTop: 64,
    flexGrow: 1,
  },
  header: {
    marginBottom: 24,
  },
  primary: {
    marginTop: 8,
    paddingVertical: 4,
  },
  secondary: {
    marginTop: 12,
  },
});
