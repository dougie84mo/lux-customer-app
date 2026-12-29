// A client's own choices for ONE shop (migration 0317 in ../app/supabase).
//
// Texts and email used to be one setting for the whole app. A client can now
// say, shop by shop, whether that shop's booking updates and reminders reach
// them by text and by email. The server sends a text only when the app-wide
// text consent (lib/smsConsent.ts) AND this shop's choice are both on, and
// skips a booking or reminder email when this shop's email is switched off.
// Push stays app-wide.
//
// The same row remembers that the mirror photo question was put to the client
// at this shop, so the pop-up after a booking shows once per shop. The photo
// consent itself is lib/photoConsent.ts; nothing here grants it.
//
// What the screens derive from a row (ticked or not, ask or not) is pure and
// tested: shopTextStartsOn / shopEmailStartsOn / shopPhotosAsk in bookingLogic.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';

export type ShopPref = {
  business_id: string;
  business_name: string;
  /** null = never chose. For texts that reads as off; for email as on. */
  sms: boolean | null;
  email: boolean | null;
  photos_asked_at: string | null;
};

// Every shop the caller has a client record at, plus any shop they saved a
// choice for. One query serves the booking screen (one shop) and the lists
// under Settings › Notifications.
export async function fetchMyShopPrefs(): Promise<ShopPref[]> {
  const { data, error } = await supabase.rpc('my_shop_prefs');
  if (error) throw error;
  return (data ?? []) as ShopPref[];
}

export function useMyShopPrefs(enabled = true) {
  return useQuery({ queryKey: ['my-shop-prefs'], enabled, queryFn: fetchMyShopPrefs });
}

/** One shop's row. `undefined` while loading, `null` when the client has no
 *  record and no saved choice there (a first visit). */
export function useMyShopPref(businessId: string | null | undefined) {
  const query = useMyShopPrefs(!!businessId);
  const pref =
    query.data === undefined
      ? undefined
      : (query.data.find((p) => p.business_id === businessId) ?? null);
  return { ...query, pref };
}

// Save a choice for one shop. Leave a channel out to keep what is saved.
export function useSetShopPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { businessId: string; sms?: boolean; email?: boolean }) => {
      const { error } = await supabase.rpc('set_my_shop_prefs', {
        p_business_id: input.businessId,
        p_sms: input.sms ?? null,
        p_email: input.email ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-shop-prefs'] });
    },
  });
}

// The mirror photo question was answered (Allow or Not now) for this shop.
export function useMarkShopPhotosAsked() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { businessId: string }) => {
      const { error } = await supabase.rpc('mark_shop_photos_asked', {
        p_business_id: input.businessId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-shop-prefs'] });
    },
  });
}
