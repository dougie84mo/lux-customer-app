// Asks for the 6-digit code from an authenticator app before a password
// change, on an account that has two-step sign-in (lib/mfa.ts says why).
//
// Open it by passing the factor id. It checks the code itself and then runs
// onVerified, staying busy until that settles; the caller closes it by
// passing null again.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { FormDialog } from '@/components/form/FormDialog';
import { isWrongMfaCodeError, verifyTotpCode } from '@/lib/mfa';

const CODE_LENGTH = 6;

type Props = {
  /** The verified authenticator factor to check against; null keeps it closed. */
  factorId: string | null;
  /** Runs once the code is accepted. */
  onVerified: () => Promise<void>;
  onCancel: () => void;
};

export function MfaCodeDialog({ factorId, onVerified, onCancel }: Props) {
  const { t } = useTranslation(['auth', 'common']);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!factorId) return;
    setCode('');
    setError(null);
    setBusy(false);
  }, [factorId]);

  const submit = async () => {
    if (!factorId || busy || code.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      await verifyTotpCode(factorId, code);
    } catch (err) {
      setError(isWrongMfaCodeError(err) ? t('mfa.wrongCode') : t('mfa.checkFailed'));
      setCode('');
      setBusy(false);
      return;
    }
    try {
      await onVerified();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Portal>
      <FormDialog visible={!!factorId} dismissable={!busy} onDismiss={onCancel}>
        <Dialog.Title>{t('mfa.title')}</Dialog.Title>
        <Dialog.Content>
          <Text variant="bodyMedium">{t('mfa.body')}</Text>
          <TextInput
            label={t('mfa.code')}
            mode="outlined"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            autoFocus
            maxLength={CODE_LENGTH}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, ''))}
            onSubmitEditing={submit}
            error={!!error}
            disabled={busy}
            style={styles.field}
          />
          <HelperText type="error" visible={!!error}>
            {error ?? ''}
          </HelperText>
        </Dialog.Content>
        <Dialog.Actions>
          <Button disabled={busy} onPress={onCancel}>
            {t('common:actions.cancel')}
          </Button>
          <Button loading={busy} disabled={busy || code.length !== CODE_LENGTH} onPress={submit}>
            {t('common:actions.continue')}
          </Button>
        </Dialog.Actions>
      </FormDialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: 12 },
});
