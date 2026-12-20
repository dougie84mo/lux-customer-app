import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Divider, HelperText, Snackbar, Text, TextInput, useTheme } from 'react-native-paper';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { router, useFocusEffect } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { supabase } from '@/lib/supabase';
import { signInWithGoogle } from '@/lib/googleAuth';
import { isAppleSignInAvailable, signInWithApple } from '@/lib/appleAuth';
import { AuthForm, authSchema } from '@/lib/schemas';
import { tMessage } from '@/lib/i18n';
import { takeSessionEnded } from '@/lib/sessionEnded';
import { useTranslation } from 'react-i18next';
import { FormScreen } from '@/components/form/FormScreen';
import { passwordEye } from '@/components/form/passwordEye';

type Mode = 'signin' | 'signup';

export default function Login() {
  const theme = useTheme();
  const { t } = useTranslation(['auth', 'common']);
  const [mode, setMode] = useState<Mode>('signin');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  // The last session ended without the person asking (lib/sessionEnded.ts).
  const [sessionEnded, setSessionEnded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (takeSessionEnded()) setSessionEnded(true);
    }, []),
  );

  useEffect(() => {
    isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  const onGoogle = async () => {
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      // On success, the auth listener swaps to the app; nothing else to do.
    } catch (err: any) {
      setFeedback(tMessage(err?.message) ?? t('login.googleFailed'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const onApple = async () => {
    if (appleLoading || submitting) return;
    setAppleLoading(true);
    try {
      await signInWithApple();
      // On success, the auth listener swaps to the app; nothing else to do.
    } catch (err: any) {
      setFeedback(tMessage(err?.message) ?? t('login.appleFailed'));
    } finally {
      setAppleLoading(false);
    }
  };

  const isSignup = mode === 'signup';
  const { control, handleSubmit, formState, reset, setError } = useForm<AuthForm>({
    resolver: zodResolver(authSchema),
    defaultValues: { email: '', password: '', name: '' },
  });

  const toggleMode = () => {
    setMode(isSignup ? 'signin' : 'signup');
    reset();
  };

  const onSubmit = async (values: AuthForm) => {
    if (isSignup && !values.name?.trim()) {
      setError('name', { message: 'auth:validation.nameRequired' });
      return;
    }
    setSubmitting(true);
    try {
      if (isSignup) {
        const { error } = await supabase.auth.signUp({
          email: values.email,
          password: values.password,
          options: { data: { name: values.name } },
        });
        if (error) throw error;
        setFeedback(t('login.accountCreated'));
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: values.email,
          password: values.password,
        });
        if (error) throw error;
      }
    } catch (err: any) {
      setFeedback(err?.message ?? t('login.genericError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormScreen ios="kav" style={{ flex: 1, backgroundColor: theme.colors.background }} contentContainerStyle={styles.scroll} overlay={
<>
<Snackbar visible={!!feedback} onDismiss={() => setFeedback(null)} duration={4000}>
        {feedback ?? ''}
      </Snackbar>
</>
}>
        <View style={styles.header}>
          <Text variant="headlineMedium" style={styles.title}>
            {t('login.title')}
          </Text>
          <Text variant="bodyMedium" style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
            {isSignup ? t('login.subtitleSignUp') : t('login.subtitleSignIn')}
          </Text>
          {sessionEnded && (
            <Text
              variant="bodyMedium"
              accessibilityRole="alert"
              style={[
                styles.notice,
                { color: theme.colors.onSurfaceVariant, backgroundColor: theme.colors.surfaceVariant },
              ]}
            >
              {t('login.sessionEnded')}
            </Text>
          )}
        </View>

        {isSignup && (
          <Controller
            control={control}
            name="name"
            render={({ field, fieldState }) => (
              <View style={styles.field}>
                <TextInput
                  label={t('login.name')}
                  mode="outlined"
                  autoCapitalize="words"
                  autoComplete="name"
                  textContentType="name"
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  error={!!fieldState.error}
                />
                <HelperText type="error" visible={!!fieldState.error}>
                  {tMessage(fieldState.error?.message)}
                </HelperText>
              </View>
            )}
          />
        )}

        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <View style={styles.field}>
              <TextInput
                label={t('login.email')}
                mode="outlined"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                keyboardType="email-address"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={!!fieldState.error}
              />
              <HelperText type="error" visible={!!fieldState.error}>
                {tMessage(fieldState.error?.message)}
              </HelperText>
            </View>
          )}
        />

        <Controller
          control={control}
          name="password"
          render={({ field, fieldState }) => (
            <View style={styles.field}>
              <TextInput
                label={t('login.password')}
                mode="outlined"
                autoCapitalize="none"
                autoComplete={isSignup ? 'password-new' : 'password'}
                textContentType={isSignup ? 'newPassword' : 'password'}
                secureTextEntry={!showPw}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={!!fieldState.error}
                right={passwordEye(showPw, () => setShowPw((v) => !v))}
              />
              <HelperText type="error" visible={!!fieldState.error}>
                {tMessage(fieldState.error?.message)}
              </HelperText>
            </View>
          )}
        />

        <Button
          mode="contained"
          onPress={handleSubmit(onSubmit)}
          loading={submitting || formState.isSubmitting}
          disabled={submitting || formState.isSubmitting}
          style={styles.primary}
        >
          {isSignup ? t('login.createAccount') : t('login.signIn')}
        </Button>

        <View style={styles.dividerRow}>
          <Divider style={styles.dividerLine} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginHorizontal: 12 }}>
            {t('login.or')}
          </Text>
          <Divider style={styles.dividerLine} />
        </View>

        {appleAvailable && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
            buttonStyle={
              theme.dark
                ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
            }
            cornerRadius={22}
            style={styles.apple}
            onPress={onApple}
          />
        )}

        <Button
          mode="outlined"
          icon="google"
          onPress={onGoogle}
          loading={googleLoading}
          disabled={googleLoading || submitting}
        >
          {t('login.continueWithGoogle')}
        </Button>

        {!isSignup && (
          <Button
            mode="text"
            onPress={() => router.push('/(auth)/forgot-password')}
            style={styles.secondary}
          >
            {t('login.forgotPassword')}
          </Button>
        )}

        <Button mode="text" onPress={toggleMode} style={styles.secondary}>
          {isSignup ? t('login.switchToSignIn') : t('login.switchToSignUp')}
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
  title: {
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 4,
    textAlign: 'center',
  },
  notice: {
    marginTop: 16,
    padding: 12,
    borderRadius: 8,
    overflow: 'hidden',
  },
  field: {
    marginBottom: 4,
  },
  primary: {
    marginTop: 8,
    paddingVertical: 4,
  },
  secondary: {
    marginTop: 12,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
  },
  dividerLine: {
    flex: 1,
  },
  apple: {
    marginBottom: 16,
    height: 44,
  },
});
