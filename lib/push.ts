import { useEffect } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { useAuth } from './auth';
import { supabase } from './supabase';
import { expectedSignOut } from './sessionEnded';
import { getPushEnabled } from './preferences';
import i18n from './i18n';
import { walkInNotificationTarget } from './walkInLogic';

// IMPORTANT: do NOT statically `import 'expo-notifications'`. Merely importing
// it runs DevicePushTokenAutoRegistration, which throws in Expo Go on SDK 53+
// ("remote notifications removed from Expo Go"). Push is a dev-build-only
// feature, so we detect Expo Go and lazy-require the module only when we're in
// a real build.
function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

// Guards the cold-start notification-response replay so it routes at most once per
// app process (getLastNotificationResponseAsync keeps returning the same tap).
let coldStartHandled = false;

function platformTag(): 'ios' | 'android' | 'web' | 'unknown' {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'web') return 'web';
  return 'unknown';
}

// EAS project id — Expo push tokens are project-scoped. Populated when the EAS
// project is created at the dev-build step; until then registration no-ops.
function easProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as any).easConfig?.projectId
  );
}

// The token this install registered in this run, so sign-out can release it.
let registeredToken: string | null = null;

/**
 * Stop this phone receiving the signed-in account's pushes. Call BEFORE
 * signing out (the delete needs the session; RLS only lets a user remove
 * their own row). Best-effort and bounded: it never throws and never holds
 * sign-out up for more than a couple of seconds.
 */
export async function releasePushToken(): Promise<void> {
  const token = registeredToken;
  if (!token) return;
  registeredToken = null;
  try {
    await Promise.race([
      supabase.from('user_push_tokens').delete().eq('token', token),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch (err) {
    console.warn('push token release skipped', err);
  }
}

/** Sign out of this phone: release its push token first, then end the session. */
export async function signOutOfDevice(): Promise<void> {
  await releasePushToken();
  // scope 'local' = this phone only. The default ('global') ended the session
  // on every phone the account was signed in on (2026-12-12).
  await expectedSignOut(() => supabase.auth.signOut({ scope: 'local' }));
}

/**
 * Acquire an Expo push token and upsert it for the signed-in user. Returns the
 * token, or null if registration couldn't complete (Expo Go, simulator, denied
 * permission, no project id yet, etc.). Never throws — push is best-effort.
 */
export async function registerForPushNotifications(userId: string): Promise<string | null> {
  try {
    // Expo Go can't do remote push (SDK 53+). Bail before touching the module.
    if (isExpoGo()) return null;
    if (!Device.isDevice) return null;

    // Lazy-load only outside Expo Go so the auto-registration side-effect never
    // runs in Expo Go.
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');

    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: i18n.t('inbox:push.androidChannelDefault'),
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== 'granted') return null;

    const projectId = easProjectId();
    if (!projectId) return null; // no EAS project yet (pre dev-build)

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResponse.data;
    if (!token) return null;

    // claim_push_token (0271) gives this phone's token to the signed-in
    // account, taking it from whoever used the phone before. A plain upsert
    // was refused by RLS for the second account on a phone, which then got no
    // pushes while the first account's kept arriving here.
    // p_app (0257): the server sends staff pushes to the business app only and
    // client pushes to LUX Booking only.
    if (!userId) return null;
    const { error } = await supabase.rpc('claim_push_token', {
      p_token: token,
      p_platform: platformTag(),
      p_device_name: Device.deviceName ?? null,
      p_app: 'booking',
    });
    if (error) {
      console.warn('push token claim failed', error.message);
      return null;
    }
    registeredToken = token;

    return token;
  } catch (err) {
    console.warn('push registration skipped', err);
    return null;
  }
}

/**
 * Forget this user's push tokens (best-effort). Called when the user turns off
 * push in Preferences so the backend stops targeting their devices. Never throws.
 */
export async function unregisterPushNotifications(userId: string): Promise<void> {
  try {
    await supabase.from('user_push_tokens').delete().eq('user_id', userId);
  } catch (err) {
    console.warn('push unregister skipped', err);
  }
}

/**
 * Clear the OS notification shade + app-icon badge. On Android the launcher
 * badge is tray-driven (it counts the cards in the notification shade), so
 * dismissing delivered notifications is what actually clears the icon badge;
 * setBadgeCountAsync(0) is belt-and-suspenders for OEMs that honour it. Call
 * when the user views their notifications in-app. No-ops in Expo Go.
 */
export async function clearDeliveredNotifications(): Promise<void> {
  try {
    if (isExpoGo() || !Device.isDevice) return;
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    await Notifications.dismissAllNotificationsAsync();
    await Notifications.setBadgeCountAsync(0);
  } catch (err) {
    console.warn('clear notifications skipped', err);
  }
}

/**
 * Registers for push whenever there's an authenticated session. No-ops in Expo
 * Go and until the EAS project exists. Mount once near the authenticated root.
 */
export function usePushNotifications() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const qc = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    // Respect the per-device push preference (Settings → Preferences).
    getPushEnabled().then((on) => {
      if (on) registerForPushNotifications(userId);
    });

    // Consume incoming push (Dev Client only; no-ops in Expo Go). A received
    // notification refreshes the in-app feed; tapping one opens the notification
    // center. The same lifecycle events also land as in-app rows via DB triggers
    // (migration 0033), so the feed is correct even without push delivery.
    if (isExpoGo() || !Device.isDevice) return;
    let receivedSub: { remove: () => void } | undefined;
    let responseSub: { remove: () => void } | undefined;
    try {
      const Notifications = require('expo-notifications') as typeof import('expo-notifications');
      const refresh = () => {
        qc.invalidateQueries({ queryKey: ['notifications', userId] });
        qc.invalidateQueries({ queryKey: ['notifications-unread', userId] });
        // A support reply also moves My requests and an open thread.
        qc.invalidateQueries({ queryKey: ['support-requests'] });
        qc.invalidateQueries({ queryKey: ['support-thread'] });
        // Most pushes are about a booking (confirmed, declined, cancelled,
        // expired): My bookings stays open under its tab and would keep the
        // old answer until a pull to refresh.
        qc.invalidateQueries({ queryKey: ['my-booking-requests'] });
        qc.invalidateQueries({ queryKey: ['my-deposits-due'] });
      };
      // Route a tapped notification: payment reminders (kind 'pay') deep-link to
      // the pay screen, live-stream requests (kind 'live_consent') to the
      // consent screen, walk-in answers (type 'walk_in_*') to that request's
      // status view; everything else opens the notification center.
      const handleNotificationResponse = (response: {
        notification: { request: { content: { data?: Record<string, unknown> } } };
      }) => {
        refresh();
        const data = response?.notification?.request?.content?.data ?? {};
        if (data.kind === 'pay' && typeof data.requestId === 'string') {
          router.push({
            pathname: '/(app)/pay/[requestId]',
            params: {
              requestId: data.requestId,
              ...(typeof data.businessName === 'string' ? { businessName: data.businessName } : {}),
              ...(typeof data.serviceName === 'string' ? { serviceName: data.serviceName } : {}),
              ...(typeof data.employeeId === 'string' ? { employeeId: data.employeeId } : {}),
              ...(typeof data.employeeName === 'string' ? { employeeName: data.employeeName } : {}),
            },
          });
          return;
        }
        // Live-stream consent request (live-consent-request Edge Function).
        if (data.kind === 'live_consent' && typeof data.sessionId === 'string') {
          router.push({ pathname: '/(app)/live-consent/[sessionId]', params: { sessionId: data.sessionId } });
          return;
        }
        // Walk-in accepted / declined / expired (notify-walk-in Edge Function).
        const walkIn = walkInNotificationTarget(data.type, data);
        if (walkIn) {
          qc.invalidateQueries({ queryKey: ['my-walk-in-requests'] });
          router.push({ pathname: '/(app)/walk-in/[businessId]', params: walkIn });
          return;
        }
        // LUX Support answered (admin-support-reply): open that conversation.
        if (data.type === 'support_reply' && typeof data.request_id === 'string') {
          router.push({ pathname: '/(app)/support-thread', params: { id: data.request_id } });
          return;
        }
        // A waitlist notice (notify-fanout, type 'waitlist'): straight to that
        // shop's booking screen, the same place the bell list opens.
        if (data.type === 'waitlist' && typeof data.business_id === 'string') {
          router.push({ pathname: '/(app)/book/[businessId]', params: { businessId: data.business_id } });
          return;
        }
        router.push('/(app)/notifications');
      };
      receivedSub = Notifications.addNotificationReceivedListener(refresh);
      responseSub = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);
      // Cold start: if a tap launched the app, route once for that tap too.
      if (!coldStartHandled) {
        coldStartHandled = true;
        Notifications.getLastNotificationResponseAsync()
          .then((r) => {
            if (r) handleNotificationResponse(r);
          })
          .catch(() => {});
      }
    } catch (err) {
      console.warn('push listeners skipped', err);
    }
    return () => {
      receivedSub?.remove();
      responseSub?.remove();
    };
  }, [userId, qc]);
}
