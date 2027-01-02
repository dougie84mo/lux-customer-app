import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Card, Text, useTheme } from 'react-native-paper';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { useFormat } from '@/lib/format';

type Section = { heading: string; body: string };
type LegalDoc = {
  /** Key in the account namespace — the chrome is translated. */
  titleKey: 'legal.privacyTitle' | 'legal.termsTitle';
  /** ISO date, shown through useFormat(). */
  updated: string;
  /** Canonical full text on the marketing site, or null where none exists. */
  url: string | null;
  sections: Section[];
};

const SUPPORT = 'support@theluxmirror.com';
const PRIVACY_EMAIL = 'privacy@theluxmirror.com';
const SITE = 'https://theluxmirror.com';

/*
 * Condensed versions of the policies published at theluxmirror.com/privacy and
 * /terms. Those pages are canonical — the store listings point at them and they
 * are what a reviewer reads. These screens exist so the same terms are readable
 * offline and inside Expo Go, and every one links out to its full text.
 *
 * Keep them in step. A summary that contradicts the canonical page is worse
 * than no summary, so when web/marketing/src/app/{privacy,terms}/page.tsx
 * changes, change the matching section here and bump UPDATED.
 *
 * Only the chrome is translated (docs/i18n.md); the section text stays English
 * and Spanish readers get a notice that the English version governs.
 */
const UPDATED = '2026-09-07';

const DOCS: Record<string, LegalDoc> = {
  privacy: {
    titleKey: 'legal.privacyTitle',
    updated: UPDATED,
    url: `${SITE}/privacy`,
    sections: [
      {
        heading: 'Who we are',
        body: 'LUX Mirror is a product of Lux Mirror LLC, 96 Commerce Drive PMB 200, Wyomissing, PA 19610.',
      },
      {
        heading: 'Our two roles',
        body: 'We control the information in your own account — your name, email, business, and billing. The client records, appointments, and photos your shop keeps belong to your shop; we process those on its instructions and never for our own purposes.',
      },
      {
        heading: 'What we collect',
        body: 'Name, email, phone, and a hashed password (or your name, email, and picture if you sign in with Google, and your name and email if you sign in with Apple). Your business, locations, services, team, clients, and appointments. Card details go straight to Stripe and never touch our servers — we keep only the brand, last four digits, and the Stripe identifiers needed to bill you. Plus app diagnostics and crash reports.',
      },
      {
        heading: 'The mirror’s camera',
        body: 'The live camera feed is processed on the mirror itself and is never streamed to us. It is not recorded, not uploaded, and not retained. An image leaves the mirror only when a member of the salon’s team deliberately takes a photo — and only if you have agreed to mirror photos at that salon: when you booked, under Account › Photos & portfolio, or in person. Each photo records that consent, who took it, and when. It goes to the salon’s private record of your visits and to your own LUX photos, and nobody else can see it. You can withdraw consent per salon or delete any photo at any time. We do not run facial recognition and we do not build biometric identifiers.',
      },
      {
        heading: 'How long photos are kept',
        body: 'Each salon sets how long it keeps client photos (30 days to 10 years; one year by default) and they are deleted automatically after that. Deleting your LUX account deletes your photos with it.',
      },
      {
        heading: 'Location',
        body: 'Only if you ask for it. Searching for shops near you uses your device’s approximate location, with your permission, to sort results. We do not build a location history.',
      },
      {
        heading: 'Who we share it with',
        body: 'Only the providers that run the service: Supabase (database, auth, storage), Stripe (payments), Resend (email), Telnyx (text messages, only if you opt in), Sentry (crash diagnostics), Firebase (push), and Google Maps. We have never sold personal information and we do not share it for advertising.',
      },
      {
        heading: 'Text messages',
        body: 'If you add a mobile number and turn on text messages, LUX Mirror sends you transactional SMS about your own appointments on behalf of the salons you book with: booking request received, appointment confirmed, reminders before it, and changes or cancellations the salon makes. Never marketing, and never without that opt-in. Texting is optional and is not a condition of booking. Message frequency may vary. Standard Message and Data Rates may apply. Reply STOP to opt out. Reply HELP for help. We keep a record of when you opted in or out, from which screen, and the wording you agreed to. We will not share mobile information with third parties for promotional or marketing purposes.',
      },
      {
        heading: 'Your rights',
        body: `Delete your account yourself under Settings → Danger zone → Delete account; it is erased immediately and every sign-in method is removed. For a copy of your data, a correction, or an export — or to request deletion without the app — email ${PRIVACY_EMAIL} from the address on the account and we respond within 30 days. Deleted data may persist in backups for up to 30 days; payment and tax records are kept, anonymized, for seven years.`,
      },
      {
        heading: 'Contact',
        body: `Privacy questions: ${PRIVACY_EMAIL}. Everything else: ${SUPPORT}.`,
      },
    ],
  },
  terms: {
    titleKey: 'legal.termsTitle',
    updated: UPDATED,
    url: `${SITE}/terms`,
    sections: [
      {
        heading: 'The agreement',
        body: 'These terms are between you and Lux Mirror LLC, a Pennsylvania limited liability company. Creating an account or using the app means you accept them. You must be 18 and, if you are signing up for a business, authorised to bind it.',
      },
      {
        heading: 'Your account',
        body: 'Keep your credentials secure. You are responsible for everything done under your account, including by team members you invite, and for removing access when someone leaves.',
      },
      {
        heading: 'Subscriptions and billing',
        body: 'Plans renew automatically at the end of each billing period until cancelled. Cancel any time in the app; you keep access through the period you have already paid for. Fees exclude tax and are non-refundable except where the law requires otherwise. We give at least 30 days’ notice before a price change applies to your renewal.',
      },
      {
        heading: 'Mirrors, reservations, and deposits',
        body: 'A reservation is free and is not a purchase. The $199 deposit is optional, moves you up the production queue, and is credited against your mirror at dispatch — ask before dispatch and we refund it. Published ship dates are estimates, not guarantees.',
      },
      {
        heading: 'Trial and warranty',
        body: 'Every mirror carries a 30-day trial from delivery and a one-year warranty against defects in materials and workmanship. The warranty does not cover accident, misuse, or damage from installation or power problems at your premises.',
      },
      {
        heading: 'Acceptable use',
        body: 'Do not access data belonging to another business, probe our security without permission, reverse-engineer mirror firmware, or photograph anyone without their knowledge and consent.',
      },
      {
        heading: 'Text messages',
        body: `LUX Mirror appointment texts is an optional text message program run by Lux Mirror LLC. When you add a mobile number and opt in, we send transactional SMS about your own appointments on behalf of the salons you book with: booking request received, appointment confirmed, reminders before an appointment, and changes or cancellations made by the salon. No marketing messages are sent. Message frequency may vary. Standard Message and Data Rates may apply; carriers are not liable for delayed or undelivered messages. Opting in is not a condition of booking. Reply STOP to any message to stop (or turn text messages off in Settings), reply HELP for help, or reply START to opt back in. Support: ${SUPPORT} or 610-718-7528.`,
      },
      {
        heading: 'Your content and ours',
        body: 'Your business details, client records, and photos stay yours; you grant us only the licence needed to run the service for you, and we do not use them to train AI models. The LUX software, firmware, hardware design, and brand stay ours.',
      },
      {
        heading: 'Disclaimers and liability',
        body: 'Apart from the hardware warranty and rights you have under consumer law, the service is provided “as is”. Our total liability is capped at what you paid us in the 12 months before a claim, or one hundred dollars, whichever is greater. Style previews are illustrative, not a promise of a result at the chair.',
      },
      {
        heading: 'Governing law',
        body: `Pennsylvania law governs, with venue in Berks County. Email ${SUPPORT} first and give us 30 days — most problems are a support ticket, not a lawsuit.`,
      },
    ],
  },
  // The salon-facing Business Terms live in the business app only; this file
  // was a byte copy of it until 2026-09-05 and shipped a doc no client screen
  // ever linked to.
};

function LegalScreen() {
  const theme = useTheme();
  const { t, i18n } = useTranslation(['account', 'common']);
  const f = useFormat();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const content = doc ? DOCS[doc] : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Appbar.Header mode="small" elevated>
        <Appbar.BackAction onPress={() => router.back()} />
        <Appbar.Content title={content ? t(content.titleKey) : t('legal.fallbackTitle')} />
      </Appbar.Header>

      {!content ? (
        <View style={styles.center}>
          <Text variant="bodyMedium">{t('legal.notFound')}</Text>
        </View>
      ) : (
        <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
          <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('legal.lastUpdated', { date: f.date(content.updated, 'dateFull') })}
          </Text>

          <Card mode="contained" style={styles.notice}>
            <Card.Content>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('legal.summaryNotice')}
              </Text>
            </Card.Content>
          </Card>

          {i18n.language === 'es' ? (
            <Card mode="contained" style={styles.notice}>
              <Card.Content>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('legal.englishOnlyNotice')}
                </Text>
              </Card.Content>
            </Card>
          ) : null}

          {content.sections.map((s) => (
            <View key={s.heading} style={styles.section}>
              <Text variant="titleMedium" style={{ fontWeight: '700', marginBottom: 4 }}>
                {s.heading}
              </Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurface, lineHeight: 20 }}>
                {s.body}
              </Text>
            </View>
          ))}

          {content.url ? (
            <Button
              mode="outlined"
              icon="open-in-new"
              style={styles.full}
              onPress={() => Linking.openURL(content.url as string)}
            >
              {t('legal.readFull')}
            </Button>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  notice: { marginTop: 12 },
  section: { marginTop: 16 },
  full: { marginTop: 28 },
});

export default withScreenErrorBoundary(LegalScreen);
