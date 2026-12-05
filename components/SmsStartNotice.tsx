import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { SMS_FROM_DISPLAY, openStartText, useSmsCarrierStopped } from '@/lib/smsConsent';

/** Shown while the texting service still blocks this number after a STOP
 *  reply (0284). Renders nothing otherwise. */
export function SmsStartNotice({ enabled = true }: { enabled?: boolean }) {
  const theme = useTheme();
  const { t } = useTranslation('inbox');
  const { data: stopped } = useSmsCarrierStopped(enabled);
  const [noApp, setNoApp] = useState(false);
  if (!enabled || !stopped) return null;
  return (
    <View style={[styles.box, { backgroundColor: theme.colors.errorContainer }]}>
      <Text variant="bodySmall" style={{ color: theme.colors.onErrorContainer }}>
        {t('sms.carrier.body', { number: SMS_FROM_DISPLAY })}
      </Text>
      <Button
        mode="contained"
        icon="message-text-outline"
        style={styles.button}
        onPress={async () => setNoApp(!(await openStartText()))}
      >
        {t('sms.carrier.button')}
      </Button>
      {noApp ? (
        <Text variant="bodySmall" style={{ color: theme.colors.onErrorContainer }}>
          {t('sms.carrier.noApp', { number: SMS_FROM_DISPLAY })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, padding: 12, marginTop: 8, gap: 8 },
  button: { alignSelf: 'flex-start' },
});
