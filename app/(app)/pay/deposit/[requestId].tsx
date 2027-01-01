import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Avatar,
  Banner,
  Button,
  Card,
  Divider,
  Snackbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { WrappingTextButton } from '@/components/WrappingTextButton';
import { useDepositCheckout } from '@/lib/checkout';
import { DepositMode, useDepositQuote, waitForSaleResolved } from '@/lib/payments';
import { shownServiceFeeCents } from '@/lib/bookingLogic';
import { useBusinessPublic } from '@/lib/businessDetail';
import { useBusinessBookingInfo } from '@/lib/booking';
import { avatarUrl, initialsOf } from '@/lib/avatars';
import { useTranslation } from 'react-i18next';
import { tMessage } from '@/lib/i18n';
import { useFormat } from '@/lib/format';

// The deposit for a request that was sent without paying it (My bookings ›
// Pay deposit). The request already exists; this secures it. Paying at booking
// time happens on the booking form's own last step (book/[businessId].tsx).
function DepositScreen() {
  const theme = useTheme();
  const qc = useQueryClient();
  const { t } = useTranslation(['payments', 'common']);
  const { money } = useFormat();
  const params = useLocalSearchParams<{
    requestId: string;
    businessId: string;
    businessName?: string;
    serviceName?: string;
    amountCents?: string;
    required?: string;
  }>();
  const requestId = params.requestId;
  const businessId = params.businessId;
  const businessName = typeof params.businessName === 'string' ? params.businessName : undefined;
  const serviceName = typeof params.serviceName === 'string' ? params.serviceName : t('deposit.yourAppointment');
  const required = params.required === '1';
  const depositCents = params.amountCents ? parseInt(params.amountCents, 10) : NaN;

  // What happens to this money if the appointment doesn't go ahead (0128). The
  // shop keeping an unused deposit used to be true by omission, stated nowhere.
  // Say it before they pay, not after.
  const { data: bookingInfo } = useBusinessBookingInfo(
    typeof businessId === 'string' ? businessId : undefined,
  );
  const forfeitCancel = bookingInfo?.policy?.deposit_forfeit_on_cancel;
  const forfeitNoShow = bookingInfo?.policy?.deposit_forfeit_on_no_show;

  const bizPublic = useBusinessPublic(businessId);
  const bizLogo = avatarUrl(bizPublic.data?.logo_url);
  const bizDisplayName = bizPublic.data?.name ?? businessName ?? t('labels.theBusiness');

  const { runDepositCheckout, processing, nativeAvailable } = useDepositCheckout();
  // The Service fee on the deposit and on a full prepay, when this shop has
  // the client pay one (build V4). The server's figures; with no quote no fee
  // is shown and none is charged.
  const quoteTarget = {
    businessId: typeof businessId === 'string' ? businessId : undefined,
    bookingRequestId: typeof requestId === 'string' ? requestId : undefined,
  };
  const depositQuote = useDepositQuote({ ...quoteTarget, mode: 'deposit' });
  const fullQuote = useDepositQuote({ ...quoteTarget, mode: 'full' });
  const depositFeeCents = shownServiceFeeCents(depositQuote.data);
  const fullFeeCents = shownServiceFeeCents(fullQuote.data);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [done, setDone] = useState<'paid' | 'finalizing' | null>(null);

  const toBookings = () => router.replace('/(app)/my-bookings');

  const pay = async (mode: DepositMode) => {
    if (!businessId || !requestId) return;
    const result = await runDepositCheckout({
      businessId,
      bookingRequestId: requestId,
      mode,
      // Only with a quote on screen: this is what lets the fee be charged.
      quotedAmountCents: (mode === 'full' ? fullQuote.data : depositQuote.data)?.amountCents,
      merchantName: businessName ?? 'LUX Booking',
    });
    if (result.status === 'canceled') return;
    if (result.status === 'failed') {
      setFeedback(tMessage(result.error) ?? t('resolved.failed'));
      // The usual reason is a total that moved: show the new one.
      depositQuote.refetch();
      fullQuote.refetch();
      return;
    }
    const resolved = result.saleId ? await waitForSaleResolved(result.saleId) : 'pending';
    qc.invalidateQueries({ queryKey: ['my-receipts'] });
    qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
    qc.invalidateQueries({ queryKey: ['my-deposits-due'] });
    if (resolved === 'succeeded') setDone('paid');
    else if (resolved === 'pending' || resolved === 'processing') setDone('finalizing');
    else setFeedback(t(`resolved.${resolved}`));
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Appbar.Header mode="small" elevated>
        {/* No back: the booking request is already placed; exit goes to Bookings. */}
        <Appbar.Action icon="close" onPress={toBookings} />
        <Appbar.Content title={required ? t('deposit.titleRequired') : t('deposit.titleSecure')} />
      </Appbar.Header>

      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {!nativeAvailable ? (
          <Banner visible icon="cellphone-arrow-down" style={styles.banner}>
            {t('deposit.nativeMissing')}
          </Banner>
        ) : null}

        {done === 'paid' ? (
          <Card style={styles.card}>
            <Card.Content style={styles.centerContent}>
              {bizLogo ? (
                <Avatar.Image size={72} source={{ uri: bizLogo }} />
              ) : (
                <Avatar.Text size={72} label={initialsOf(bizDisplayName)} />
              )}
              <View style={styles.paidBadgeRow}>
                <Avatar.Icon size={22} icon="check" color="#fff" style={{ backgroundColor: '#2e7d32' }} />
                <Text variant="titleMedium" style={{ color: '#2e7d32', fontWeight: '700', marginLeft: 6 }}>
                  {t('labels.depositPaid')}
                </Text>
              </View>
              <Text variant="titleMedium" style={styles.doneTitle}>
                {t('deposit.reservedWith', { business: bizDisplayName })}
              </Text>
              <Text variant="bodyMedium" style={styles.doneBody}>
                {t('deposit.securedBody')}
              </Text>
              <Button mode="contained" style={{ marginTop: 16 }} onPress={toBookings}>
                {t('deposit.viewBookings')}
              </Button>
            </Card.Content>
          </Card>
        ) : done === 'finalizing' ? (
          <Card style={styles.card}>
            <Card.Content style={styles.centerContent}>
              <ActivityIndicator />
              <Text variant="titleMedium" style={{ marginTop: 12, fontWeight: '700' }}>
                {t('deposit.finalizingTitle')}
              </Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 8, textAlign: 'center' }}>
                {t('deposit.finalizingBody')}
              </Text>
              <Button mode="contained" style={{ marginTop: 16 }} onPress={toBookings}>
                {t('deposit.viewBookings')}
              </Button>
            </Card.Content>
          </Card>
        ) : (
          <>
            <Card style={styles.card}>
              <Card.Content>
                <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                  {required ? t('deposit.headingRequired') : t('deposit.headingSecure')}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
                  {serviceName}
                  {businessName ? ` · ${businessName}` : ''}
                </Text>
                {Number.isFinite(depositCents) ? (
                  <>
                    <Divider style={{ marginVertical: 12 }} />
                    <View style={styles.lineRow}>
                      <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                        {t('labels.deposit')}
                      </Text>
                      <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                        {money(depositCents)}
                      </Text>
                    </View>
                    {depositFeeCents > 0 && depositQuote.data ? (
                      <>
                        <View style={styles.lineRow}>
                          <Text variant="bodyMedium">{t('labels.serviceFee')}</Text>
                          <Text variant="bodyMedium">{money(depositFeeCents)}</Text>
                        </View>
                        <View style={styles.lineRow}>
                          <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                            {t('labels.total')}
                          </Text>
                          <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                            {money(depositQuote.data.amountCents)}
                          </Text>
                        </View>
                      </>
                    ) : null}
                  </>
                ) : null}
                {required ? (
                  <Text variant="bodyMedium" style={{ marginTop: 12, fontWeight: '700' }}>
                    {t('deposit.notConfirmedUntilPaid')}
                  </Text>
                ) : null}
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 12 }}>
                  {t('deposit.appliedNote')}
                </Text>
                {depositFeeCents > 0 || fullFeeCents > 0 ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 6 }}>
                    {t('pay.serviceFeeNote')}
                  </Text>
                ) : null}
                {forfeitCancel !== undefined || forfeitNoShow !== undefined ? (
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant, marginTop: 6 }}
                  >
                    {forfeitCancel && forfeitNoShow
                      ? t('deposit.forfeitBoth')
                      : forfeitCancel
                        ? t('deposit.forfeitCancel')
                        : forfeitNoShow
                          ? t('deposit.forfeitNoShow')
                          : t('deposit.refundedOnCancel')}
                  </Text>
                ) : null}
              </Card.Content>
            </Card>

            <Button
              mode="contained"
              icon="credit-card-outline"
              style={styles.payBtn}
              loading={processing}
              disabled={processing || !nativeAvailable || depositQuote.isFetching}
              onPress={() => pay('deposit')}
            >
              {depositQuote.data && depositFeeCents > 0
                ? t('deposit.payDepositAmount', { amount: money(depositQuote.data.amountCents) })
                : Number.isFinite(depositCents)
                  ? t('deposit.payDepositAmount', { amount: money(depositCents) })
                  : t('deposit.payDeposit')}
            </Button>

            {/* Not a Paper Button: its label is one line and cut the amount
                off ("… ($47.03 with the Ser…"). This one wraps. */}
            <WrappingTextButton
              style={styles.secondaryBtn}
              disabled={processing || !nativeAvailable || fullQuote.isFetching}
              onPress={() => pay('full')}
            >
              {fullQuote.data && fullFeeCents > 0
                ? t('deposit.prepayFullWithFee', { amount: money(fullQuote.data.amountCents) })
                : t('deposit.prepayFull')}
            </WrappingTextButton>

            <Button mode="text" textColor={theme.colors.onSurfaceVariant} onPress={toBookings} disabled={processing}>
              {required ? t('common:actions.notNow') : t('deposit.skip')}
            </Button>
          </>
        )}
      </ScrollView>

      <Snackbar visible={!!feedback} onDismiss={() => setFeedback(null)} duration={5000}>
        {feedback ?? ''}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16 },
  banner: { marginBottom: 12 },
  card: { marginBottom: 12 },
  centerContent: { alignItems: 'center', paddingVertical: 16 },
  // Full width (alignSelf 'stretch'): a bold centred line sized to its own
  // words lost its last word on Android (see pay/[requestId].tsx).
  doneTitle: { alignSelf: 'stretch', fontWeight: '700', marginTop: 8, textAlign: 'center' },
  doneBody: { alignSelf: 'stretch', marginTop: 4, textAlign: 'center' },
  paidBadgeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between' },
  payBtn: { marginTop: 4 },
  secondaryBtn: { marginTop: 8 },
});

// A hidden tab stays mounted, so without the key the "Deposit paid" state of
// one booking would still be showing when the next booking's deposit opens.
// One instance per booking request.
function DepositRoute() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  return <DepositScreen key={requestId} />;
}

export default withScreenErrorBoundary(DepositRoute);
