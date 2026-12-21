import { Fragment } from 'react';
import { Redirect, Tabs } from 'expo-router';
import { Icon, useTheme } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/lib/auth';
import { usePushNotifications } from '@/lib/push';
import { usePaymentReminders } from '@/lib/paymentReminders';
import { useRealtimeMySales } from '@/lib/realtime';
import { useRealtimeMyWalkIns } from '@/lib/walkIn';
import { DuePaymentPrompt } from '@/components/DuePaymentPrompt';

// Customer app — a single client persona, so the tab bar is fixed (no
// business/personal branching). Screens that exist as files but aren't tabs
// (booking flow, photos, notifications, legal) stay navigable via router.push().
export default function AppLayout() {
  const { session, loading } = useAuth();
  const theme = useTheme();
  const { t } = useTranslation();

  // Register for push whenever authenticated. No-ops until the EAS project id
  // exists (Dev Client); safe to mount now.
  usePushNotifications();
  // Live payment-status updates across receipts + bookings (sales is in the
  // realtime publication as of 2026-06-28).
  useRealtimeMySales(session?.user.id);
  // Walk-in requests (0244): the shop's answer reaches the status screen and
  // My bookings the moment it is written.
  useRealtimeMyWalkIns(session?.user.id);
  // Keep on-device payment reminders in sync with the client's bookings (fires a
  // local notification at appointment time; no-ops in Expo Go / without push).
  usePaymentReminders();

  if (loading) return null;
  if (!session) return <Redirect href="/(auth)/login" />;

  const renderIcon = (name: string) => {
    const TabIcon = ({ color, size }: { color: string; size: number }) => (
      <Icon source={name} color={color} size={size} />
    );
    TabIcon.displayName = `TabIcon(${name})`;
    return TabIcon;
  };

  const screenOptions = {
    headerShown: false,
    tabBarActiveTintColor: theme.colors.primary,
    tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
    tabBarStyle: {
      backgroundColor: theme.colors.surface,
      borderTopColor: theme.colors.surfaceVariant,
    },
    tabBarLabelStyle: { fontSize: 11 },
  };

  return (
    <Fragment>
      {/* Global "pay for the appointment you're at" nudge — surfaces over any tab
          and re-fires when the app returns to the foreground. */}
      <DuePaymentPrompt />
      <Tabs backBehavior="history" screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: renderIcon('home-variant') }} />
      <Tabs.Screen
        name="discover"
        options={{ title: t('tabs.book'), tabBarIcon: renderIcon('storefront-outline') }}
      />
      <Tabs.Screen
        name="my-bookings"
        options={{ title: t('tabs.bookings'), tabBarIcon: renderIcon('calendar-check') }}
      />
      {/* Retail (0247): browse-only — products are bought in the shop. */}
      <Tabs.Screen name="shop" options={{ title: t('tabs.shop'), tabBarIcon: renderIcon('shopping-outline') }} />
      <Tabs.Screen
        name="account"
        options={{ title: t('tabs.account'), tabBarIcon: renderIcon('account-circle-outline') }}
      />

      {/* Navigable, but not bottom-tab items. */}
      <Tabs.Screen name="business/[businessId]" options={{ href: null }} />
      <Tabs.Screen name="book/[businessId]" options={{ href: null }} />
      <Tabs.Screen name="walk-in/[businessId]" options={{ href: null }} />
      <Tabs.Screen name="pay/[requestId]" options={{ href: null }} />
      <Tabs.Screen name="pay/deposit/[requestId]" options={{ href: null }} />
      <Tabs.Screen name="receipts" options={{ href: null }} />
      <Tabs.Screen name="receipts/[saleId]" options={{ href: null }} />
      <Tabs.Screen name="live-consent/[sessionId]" options={{ href: null }} />
      <Tabs.Screen name="provider/[userId]" options={{ href: null }} />
      <Tabs.Screen name="favorites" options={{ href: null }} />
      <Tabs.Screen name="profile" options={{ href: null }} />
      <Tabs.Screen name="settings-notifications" options={{ href: null }} />
      <Tabs.Screen name="settings-photos" options={{ href: null }} />
      <Tabs.Screen name="settings-account" options={{ href: null }} />
      <Tabs.Screen name="settings-password" options={{ href: null }} />
      <Tabs.Screen name="support" options={{ href: null }} />
      <Tabs.Screen name="support-requests" options={{ href: null }} />
      <Tabs.Screen name="support-thread" options={{ href: null }} />
      <Tabs.Screen name="system-status" options={{ href: null }} />
      <Tabs.Screen name="help" options={{ href: null }} />
      <Tabs.Screen name="help-article" options={{ href: null }} />
      <Tabs.Screen name="my-photos" options={{ href: null }} />
      <Tabs.Screen name="notifications" options={{ href: null }} />
      <Tabs.Screen name="legal/[doc]" options={{ href: null }} />
      </Tabs>
    </Fragment>
  );
}
