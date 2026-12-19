import 'react-native-url-polyfill/auto';
import { createClient, isAuthApiError, isAuthSessionMissingError } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as aesjs from 'aes-js';
import { Platform } from 'react-native';
import i18n from './i18n';

// expo-secure-store rejects values larger than 2048 bytes. A Supabase session
// (access token + refresh token + user object) routinely exceeds that, so a
// plain SecureStore adapter silently fails to persist it — the user gets logged
// out at random. LargeSecureStore works around the limit the way Supabase's own
// docs recommend: a per-key AES-256 key is generated and kept in SecureStore
// (tiny, hardware-backed), while the encrypted session ciphertext is stored in
// AsyncStorage (which has no size cap). The plaintext session never touches
// AsyncStorage. Web has neither the limit nor SecureStore, so it uses plain
// AsyncStorage.
class LargeSecureStore {
  private async encrypt(key: string, value: string): Promise<string> {
    const encryptionKey = Crypto.getRandomBytes(256 / 8);
    const cipher = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
    const encryptedBytes = cipher.encrypt(aesjs.utils.utf8.toBytes(value));

    await SecureStore.setItemAsync(key, aesjs.utils.hex.fromBytes(encryptionKey));
    return aesjs.utils.hex.fromBytes(encryptedBytes);
  }

  private async decrypt(key: string, value: string): Promise<string | null> {
    const encryptionKeyHex = await SecureStore.getItemAsync(key);
    if (!encryptionKeyHex) return null;

    const cipher = new aesjs.ModeOfOperation.ctr(
      aesjs.utils.hex.toBytes(encryptionKeyHex),
      new aesjs.Counter(1),
    );
    const decryptedBytes = cipher.decrypt(aesjs.utils.hex.toBytes(value));
    return aesjs.utils.utf8.fromBytes(decryptedBytes);
  }

  async getItem(key: string): Promise<string | null> {
    const encrypted = await AsyncStorage.getItem(key);
    if (!encrypted) return null;
    return this.decrypt(key, encrypted);
  }

  async setItem(key: string, value: string): Promise<void> {
    await AsyncStorage.setItem(key, await this.encrypt(key, value));
  }

  async removeItem(key: string): Promise<void> {
    await AsyncStorage.removeItem(key);
    await SecureStore.deleteItemAsync(key);
  }
}

const storage = Platform.OS === 'web' ? AsyncStorage : new LargeSecureStore();

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. ' +
      'Copy .env.example to .env and fill in your Supabase project values.',
  );
}

// A session can be ended on the server while this phone still holds its copy:
// the account signed out everywhere, the password changed, the account was
// removed. The access token keeps passing PostgREST until it expires, but an
// Edge Function asks Auth who the caller is and answers 401. Before this
// check the app showed the raw error ("unauthenticated") and stayed on the
// screen as if signed in (2026-12-12).
//
// So: on a 401 from a function, PostgREST or storage, ask Auth whether the
// session still exists. Gone -> clear it on this phone (lib/auth.tsx then
// routes to sign-in, which shows a plain notice) and answer the caller with a
// plain message. Still there -> the 401 was about something else and goes
// through untouched. Auth's own requests are never inspected here, so the
// check cannot call itself.
//
// A 401 only ever comes from an Edge Function while the access token is still
// good, so a phone that never called one went on working for up to an hour
// (seen 2026-12-19: 8 minutes of screens after the session was deleted). The
// same check now also runs on its own while the app is open: see
// checkSessionEnded below and useSessionWatch in lib/auth.tsx.
const SESSION_CHECK_TIMEOUT_MS = 5000;
let sessionCheck: Promise<boolean> | null = null;

async function checkSessionGone(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false; // not signed in: a 401 is the expected answer
    // With the token passed in, supabase-js does not hold its auth lock for
    // the length of the request, so a slow answer cannot queue every other
    // call behind this one. Auth looks up the session the token names.
    const { error } = await supabase.auth.getUser(data.session.access_token);
    if (!error) return false;
    const status = (error as { status?: number }).status;
    const gone =
      isAuthSessionMissingError(error) ||
      (isAuthApiError(error) && (status === 401 || status === 403));
    if (gone) await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    return gone;
  } catch {
    return false; // offline or unknown: leave the session alone
  }
}

/** One check at a time, however many requests fail together. */
function sessionIsGone(): Promise<boolean> {
  if (!sessionCheck) {
    const check = Promise.race([
      checkSessionGone(),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SESSION_CHECK_TIMEOUT_MS)),
    ]).finally(() => {
      sessionCheck = null;
    });
    sessionCheck = check;
  }
  return sessionCheck;
}

/**
 * Ask Auth now whether this phone's session still exists, and clear it here
 * if it was ended on the server. True only when it was ended; offline, slow
 * or signed out already all answer false and change nothing. Shares the one
 * running check with the 401 path above.
 */
export function checkSessionEnded(): Promise<boolean> {
  return sessionIsGone();
}

const sessionWatchingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.status !== 401) return res;
  const url = typeof input === 'string' ? input : String((input as { url?: string }).url ?? input);
  if (!/\/(functions|rest|storage)\/v1\//.test(url)) return res;
  if (!(await sessionIsGone())) return res;
  const message = i18n.t('auth:login.sessionEnded');
  return new Response(JSON.stringify({ error: message, message, code: 'session_ended' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: sessionWatchingFetch },
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // PKCE: OAuth/magic-link redirects come back with a ?code= we exchange
    // manually (see lib/googleAuth.ts). Does not affect email/password sign-in.
    flowType: 'pkce',
  },
});
