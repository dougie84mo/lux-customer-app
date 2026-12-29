// Text-message (SMS) opt-in — client side (migration 0174 in ../app/supabase).
//
// LUX texts a client only after they added a mobile number and switched
// texts on themselves: Settings › Text messages, or the unticked box on the
// booking confirm step. On top of that consent each shop has its own choice
// (lib/shopPrefs.ts, 0317): a shop texts a client only while both are on. The server keeps an append-only record of every
// opt-in / opt-out (who, when, from which screen, which wording) because the
// carriers' 10DLC rules and the TCPA both ask for it. Replying STOP to any
// text opts out too (handled server-side once the provider is wired).
//
// SMS_CONSENT_VERSION must equal sms_consent_version() in the database. Bump
// both in the same release that changes SMS_CONSENT_CTA below.

import { useCallback, useEffect } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';

export const SMS_CONSENT_VERSION = '2026-09-07';

// The disclosure shown beside the switch / checkbox. It follows the carrier
// (Telnyx / TCR) opt-in template sentence for sentence — the 2026-09-07
// campaign rejection was for the wording drifting from it. Change it here, in
// prompts/SMS_TELNYX_RUNBOOK.md §3, and on theluxmirror.com/policies/text-messages
// together, and bump SMS_CONSENT_VERSION + sms_consent_version().
// Not translated (docs/i18n.md): this is the recorded consent wording. A
// non-English screen shows it as-is under a summary line (inbox:sms.legalNote).
export const SMS_CONSENT_CTA =
  'By providing your phone number, you agree to receive SMS appointment confirmations, reminders and updates from LUX Mirror on behalf of the salons you book with. Message frequency may vary. Standard Message and Data Rates may apply. Reply STOP to opt out. Reply HELP for help. We will not share mobile information with third parties for promotional or marketing purposes.';

// Part of the carrier-reviewed opt-in form; kept English with the CTA.
export const SMS_CONSENT_CHECKBOX_LABEL = 'Text me appointment updates';

export type SmsStatus = {
  phone_e164: string | null;
  sms_on: boolean;
  consent_version: string | null;
  is_current: boolean;
  changed_at: string | null;
  /** Latest consent change (0193): 'keyword' + 'opt_out' = replied STOP. */
  last_action?: 'opt_in' | 'opt_out' | null;
  last_source?: string | null;
};

export type SmsConsentSource = 'booking_confirm' | 'settings';

export function useMySmsStatus(enabled = true) {
  const query = useQuery({
    queryKey: ['my-sms-status'],
    enabled,
    queryFn: async (): Promise<SmsStatus | null> => {
      const { data, error } = await supabase.rpc('my_sms_status');
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return (row ?? null) as SmsStatus | null;
    },
  });

  // The status can change off-device (a STOP / START reply to a text), and
  // tab screens stay mounted, so re-read it whenever the screen regains focus
  // or the app returns to the foreground. The query client turns
  // refetchOnWindowFocus off globally, hence the explicit wiring here.
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (enabled) refetch();
    }, [enabled, refetch]),
  );
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refetch();
    });
    return () => sub.remove();
  }, [enabled, refetch]);

  return query;
}

export function useSetSmsConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      phoneE164: string | null;
      on: boolean;
      source: SmsConsentSource;
    }): Promise<SmsStatus | null> => {
      const { data, error } = await supabase.rpc('set_sms_consent', {
        p_phone_e164: input.phoneE164,
        p_on: input.on,
        p_source: input.source,
        p_consent_version: input.on ? SMS_CONSENT_VERSION : null,
        p_user_agent: null,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return (row ?? null) as SmsStatus | null;
    },
    onSuccess: (row) => {
      if (row) qc.setQueryData(['my-sms-status'], row);
      qc.invalidateQueries({ queryKey: ['my-sms-status'] });
      qc.invalidateQueries({ queryKey: ['my-sms-carrier-stopped'] });
      qc.invalidateQueries({ queryKey: ['my-profile'] });
      // Opting in / out rewrites the sms_* switches on the server (0290).
      qc.invalidateQueries({ queryKey: ['user-notification-channels'] });
    },
  });
}

// ---------------------------------------------------------------------------
// The carrier's own STOP block (0284). A STOP reply is enforced by the texting
// service: nothing reaches the number until the person texts START from their
// phone, whatever this app's switch says. While that is so, the apps show how
// to lift it, with a button that opens Messages with START typed.

/** The number LUX texts come from (Telnyx). */
export const SMS_FROM_E164 = '+12677341011';
export const SMS_FROM_DISPLAY = '(267) 734-1011';

export function useSmsCarrierStopped(enabled = true) {
  const query = useQuery({
    queryKey: ['my-sms-carrier-stopped'],
    enabled,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.rpc('my_sms_carrier_stopped');
      if (error) throw error;
      return data === true;
    },
  });
  // Clears when the START reply arrives off-device: re-read on focus and when
  // the app comes back from Messages.
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (enabled) refetch();
    }, [enabled, refetch]),
  );
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refetch();
    });
    return () => sub.remove();
  }, [enabled, refetch]);
  return query;
}

/** Open Messages with START typed to the LUX number. iOS takes '&body=',
 *  Android '?body='. Resolves false when no messaging app could be opened. */
export async function openStartText(): Promise<boolean> {
  const url =
    Platform.OS === 'ios' ? `sms:${SMS_FROM_E164}&body=START` : `sms:${SMS_FROM_E164}?body=START`;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
